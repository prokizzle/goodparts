import { useEffect, useMemo, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../store/journalStore';
import {
  ENTRY_STAGES,
  JobState,
  PipelineJob,
  agoText,
  entryStatusStageIndex,
  subIndexFor,
} from '../data/pipeline';
import {
  STATUS_TO_STATE,
  STATUS_BASELINE_FRACTION,
  isRunningStatus,
  failedStageIndexFromError,
} from '../data/pipelineUtils';
import { zonedFormatter } from '../utils/zonedFormatter';

// One formatter for every row (goodparts-bs5, PERF-07): the list maps up to 200 entries on each
// status change, and on Hermes toLocaleDateString with options builds a new formatter per call.
const ENTRY_HINT_FORMAT = zonedFormatter('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const globalSubs = new Map<string, () => void>();
const globalRefCounts = new Map<string, number>();

function acquireSubscription(entryId: string, subscribe: () => () => void): void {
  const next = (globalRefCounts.get(entryId) ?? 0) + 1;
  globalRefCounts.set(entryId, next);
  if (next === 1 && !globalSubs.has(entryId)) {
    try {
      globalSubs.set(entryId, subscribe());
    } catch (err) {
      Sentry.captureException(err, {
        tags: {
          module: 'pipeline',
          phase: 'listener',
          operation: 'subscribe',
          flow: 'pipelineListener',
        },
      });
      // Roll back the refcount so a transient subscribe failure does not lock
      // out future acquire attempts for this entry.
      const rolled = (globalRefCounts.get(entryId) ?? 1) - 1;
      if (rolled <= 0) globalRefCounts.delete(entryId);
      else globalRefCounts.set(entryId, rolled);
      console.error('Pipeline subscribe failed', entryId, err);
    }
  }
}

function releaseSubscription(entryId: string): void {
  const current = globalRefCounts.get(entryId) ?? 0;
  if (current <= 1) {
    globalRefCounts.delete(entryId);
    const unsub = globalSubs.get(entryId);
    if (unsub) {
      try {
        unsub();
      } catch (err) {
        Sentry.captureException(err, {
          tags: {
            module: 'pipeline',
            phase: 'listener',
            operation: 'unsubscribe',
            flow: 'pipelineListener',
          },
        });
        console.error('Pipeline unsubscribe failed', entryId, err);
      }
    }
    globalSubs.delete(entryId);
  } else {
    globalRefCounts.set(entryId, current - 1);
  }
}

export function usePipelineJobs(): PipelineJob[] {
  const entries = useJournalStore((s) => s.entries);
  const pipelineStatuses = useJournalStore((s) => s.pipelineStatuses);
  const pipelineErrors = useJournalStore((s) => s.pipelineErrors);
  const watchPipeline = useJournalStore((s) => s.watchPipeline);

  // Prefer the most recent status from pipelineStatuses (set by watchPipeline
  // snapshots) over entry.status (only refreshed by loadAll), so the listener
  // scope responds to live transitions instead of waiting for a reload.
  const activeEntryIds = useMemo(
    () =>
      entries
        .filter((e) => isRunningStatus(pipelineStatuses[e.id]?.status ?? e.status ?? 'unknown'))
        .map((e) => e.id),
    [entries, pipelineStatuses]
  );

  const acquiredIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set(activeEntryIds);
    const prev = acquiredIds.current;
    // Acquire only newly-added ids and release only removed ids so persistent
    // entries keep their existing status watcher across renders.
    for (const id of next) {
      if (!prev.has(id)) acquireSubscription(id, () => watchPipeline(id));
    }
    for (const id of prev) {
      if (!next.has(id)) releaseSubscription(id);
    }
    acquiredIds.current = next;
  }, [activeEntryIds, watchPipeline]);

  useEffect(() => () => {
    for (const id of acquiredIds.current) releaseSubscription(id);
    acquiredIds.current = new Set();
  }, []);

  return useMemo(() => {
    return entries.map((entry): PipelineJob => {
      const ps = pipelineStatuses[entry.id];
      const subscribeError = pipelineErrors[entry.id];
      const status = ps?.status ?? entry.status ?? 'unknown';
      const knownState = STATUS_TO_STATE[status];
      // 'unknown' is the benign fallback for legacy entries that pre-date the
      // pipeline-status tracking. They will never receive a status
      // update, so treat them as terminal/done rather than parking them in
      // 'queued' (which would imply still-pending work). Any OTHER unrecognized
      // value indicates real drift and is surfaced as failed.
      const isBenignUnknown = !knownState && status === 'unknown';
      const state: JobState = subscribeError
        ? 'failed'
        : knownState ?? (isBenignUnknown ? 'done' : 'failed');
      const unknownStatusError = knownState || isBenignUnknown
        ? undefined
        : `Unrecognized status "${status}"`;

      // For terminal states, the live status ('enriched'/'failed') is not a stage key,
      // so fall back to the last non-terminal stage seen. 'done' renders past the last
      // stage so connectors fully fill; 'failed' renders at the stage that failed.
      const stageKeyForRender = state === 'done' || state === 'failed'
        ? ps?.lastStageKey ?? status
        : status;
      // entryStatusStageIndex, not the plain lookup: a status this build no longer draws
      // (an older worker's forecasting/synthesizing) resolves to the last drawn stage
      // rather than to -1, which the floor below would turn into "Transcribing".
      const lookupRaw = entryStatusStageIndex(stageKeyForRender);
      const errorStageIdx = state === 'failed' ? failedStageIndexFromError(entry.analysisError) : -1;
      // For failed entries with no in-memory lastStageKey (typical after an
      // app restart), recover the failure stage from the analysisError prefix
      // written by functions/src/pipeline.ts (`${stage.name}: ...`).
      const stageIndexRaw = lookupRaw >= 0 ? lookupRaw : errorStageIdx;
      const stageIndex = state === 'done'
        ? ENTRY_STAGES.length
        : stageIndexRaw >= 0
          ? stageIndexRaw
          : 0;
      // pipelineStatuses.fraction is an OVERALL 0-1 progress across the whole
      // pipeline (e.g. 0.05 for received, 0.35 for analyzing). Convert to a
      // 0-1 fraction within the current stage before passing to jobProgress /
      // subIndexFor, which both expect within-stage progress.
      const overallFraction = ps?.fraction ?? STATUS_BASELINE_FRACTION[status] ?? 0;
      const stageProgress = state === 'done'
        ? 1
        : Math.min(Math.max(overallFraction * ENTRY_STAGES.length - stageIndex, 0), 1);
      const stage = ENTRY_STAGES[Math.min(stageIndex, ENTRY_STAGES.length - 1)];

      const transcript = entry.transcript ?? '';
      const title = transcript.length === 0
        ? 'Voice entry'
        : transcript.length > 50
          ? `${transcript.substring(0, 47)}...`
          : transcript;

      const createdAtMs = entry.createdAt?.getTime();
      const entryHint = entry.createdAt ? ENTRY_HINT_FORMAT(entry.createdAt) : undefined;

      const failureMessage = subscribeError
        ?? ps?.errorMessage
        ?? entry.analysisError
        ?? unknownStatusError
        ?? (state === 'failed' ? 'Processing did not complete. Tap to see details.' : undefined);

      const updatedAtMs = entry.updatedAt?.getTime();
      // For terminal entries, prefer the live snapshot's finishedAt, then the
      // entry's updatedAt, and as a last resort fall back to createdAt so
      // 'Done today' grouping still has a timestamp to bucket by after a
      // relaunch (better an approximation than missing entirely).
      const finishedAtMs = state === 'done' || state === 'failed'
        ? (ps?.finishedAt ?? updatedAtMs ?? createdAtMs)
        : undefined;
      const renderedStageKey = ENTRY_STAGES[Math.min(stageIndex, ENTRY_STAGES.length - 1)]?.key ?? status;

      return {
        id: entry.id,
        type: 'entry',
        title,
        sub: createdAtMs ? `Voice · ${agoText(createdAtMs)}` : undefined,
        entryHint,
        state,
        stageIndex,
        stageKey: renderedStageKey,
        stageProgress,
        subIndex: subIndexFor(stage, stageProgress),
        startedAt: createdAtMs,
        finishedAt: finishedAtMs,
        error: state === 'failed' ? failureMessage : undefined,
        failedStage: state === 'failed'
          ? (stageIndexRaw >= 0 ? ENTRY_STAGES[stageIndexRaw].gentle : undefined)
          : undefined,
      };
    });
  }, [entries, pipelineStatuses, pipelineErrors]);
}
