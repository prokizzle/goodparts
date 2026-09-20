import * as Sentry from '@sentry/react-native';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { USE_SUPABASE } from '../supabase/config';
import * as sb from '../supabase/journal';
import { toError } from '../utils/errors';
import { dateFromTimestamp } from './dateHelpers';
import type { PipelineStatusRecord } from './journalStoreTypes';
import {
  computePipelineSnapshotUpdate,
  isTerminalPipelineStatus,
} from './pipelineStatusUpdate';
import type { SessionScope } from './sessionScope';

const POLL_INTERVAL_MS = 4_000;
const POLL_MAX = 150;

export interface PipelineWatcherDeps {
  uid: string;
  entryId: string;
  session: SessionScope;
  getSnapshotState: () => {
    pipelineStatuses: Record<string, PipelineStatusRecord>;
    pipelineErrors: Record<string, string>;
    isLoading: boolean;
  };
  applySnapshotUpdate: (update: {
    pipelineStatuses?: Record<string, PipelineStatusRecord>;
    pipelineErrors?: Record<string, string>;
  }) => void;
  reloadAll: () => Promise<void>;
  clearPipelineStatus: (entryId: string) => void;
  setPipelineError: (entryId: string, message: string) => void;
}

export function createPipelineWatcher(deps: PipelineWatcherDeps): () => void {
  const { uid, entryId, session } = deps;

  const apply = (status: string, updatedAtMs: number | undefined, rawError: unknown) => {
    if (!session.isCurrent()) return;
    const update = computePipelineSnapshotUpdate(
      deps.getSnapshotState(),
      entryId,
      status,
      updatedAtMs,
      rawError,
    );
    if (!update) return;
    deps.applySnapshotUpdate(update);
    const stage = update.pipelineStatuses?.[entryId];
    if (stage && isTerminalPipelineStatus(stage.status) && !deps.getSnapshotState().isLoading) {
      void deps.reloadAll().catch((e) => {
        Sentry.captureException(toError(e), { tags: { flow: 'loadAllAfterPipeline', entryId } });
      });
    }
  };

  if (USE_SUPABASE) {
    return createSupabasePipelineWatcher(deps, apply);
  }

  const ref = doc(db, 'users', uid, 'entries', entryId);
  return onSnapshot(
    ref,
    (snap) => {
      try {
        if (!snap.exists()) return;
        const data = snap.data();
        apply(data.status || 'unknown', dateFromTimestamp(data.updatedAt)?.getTime(), data.analysisError);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'pipelineSnapshot', entryId } });
      }
    },
    (err) => {
      Sentry.captureException(toError(err), { tags: { flow: 'pipelineListener', entryId } });
      if (!session.isCurrent()) return;
      deps.setPipelineError(entryId, err.message || String(err));
    },
  );
}

function createSupabasePipelineWatcher(
  deps: PipelineWatcherDeps,
  apply: (status: string, updatedAtMs: number | undefined, rawError: unknown) => void,
): () => void {
  const { entryId, session } = deps;
  let unsub: (() => void) | null = null;
  let cancelled = false;
  let done = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const feed = (row: { status: string; updated_at: string | null; analysis_error: string | null }) => {
    try {
      apply(
        row.status || 'unknown',
        row.updated_at ? new Date(row.updated_at).getTime() : undefined,
        row.analysis_error,
      );
      if (isTerminalPipelineStatus(row.status)) {
        done = true;
        stopPolling();
      }
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'pipelineSnapshot', entryId } });
    }
  };

  let polling = false;
  let pollCount = 0;

  const giveUp = () => {
    if (!session.isCurrent()) return;
    done = true;
    stopPolling();
    deps.clearPipelineStatus(entryId);
    if (!deps.getSnapshotState().isLoading) {
      void deps.reloadAll().catch((e) => {
        Sentry.captureException(toError(e), { tags: { flow: 'pipelinePollGiveUp', entryId } });
      });
    }
  };

  const tick = async () => {
    if (cancelled || polling || pollTimer === null) return;
    if (!session.isCurrent()) {
      stopPolling();
      return;
    }
    if (pollCount >= POLL_MAX) return giveUp();
    polling = true;
    try {
      pollCount += 1;
      const row = await sb.getEntryStatus(entryId);
      if (cancelled || pollTimer === null) return;
      if (!row) {
        done = true;
        stopPolling();
        return;
      }
      feed(row);
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'pipelinePoll', entryId } });
    } finally {
      polling = false;
    }
  };

  const startPolling = () => {
    if (pollTimer || cancelled || done || !session.isCurrent()) return;
    pollTimer = setInterval(() => void tick(), POLL_INTERVAL_MS);
  };

  const onErr = () => {
    if (!session.isCurrent()) return;
    if (done) return;
    startPolling();
  };

  let gotRealtime = false;
  void sb
    .subscribeEntryStatus(
      entryId,
      (row) => {
        gotRealtime = true;
        stopPolling();
        feed(row);
      },
      onErr,
    )
    .then(async (u) => {
      if (cancelled || !session.isCurrent()) {
        u();
        return;
      }
      unsub = u;
      try {
        const row = await sb.getEntryStatus(entryId);
        if (row && !cancelled && !gotRealtime && session.isCurrent()) feed(row);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'pipelineSeed', entryId } });
      }
    })
    .catch((err) => {
      Sentry.captureException(toError(err), { tags: { flow: 'pipelineListener', entryId } });
      if (!session.isCurrent()) return;
      startPolling();
    });

  return () => {
    cancelled = true;
    stopPolling();
    unsub?.();
  };
}
