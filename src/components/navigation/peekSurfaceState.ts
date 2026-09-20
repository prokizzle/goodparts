/**
 * What the app top bar's peek region shows, decided outside the view.
 *
 * The peek region has TWO possible occupants — a pending take (transcription
 * running on this device, before any entry exists) and the server pipeline jobs
 * that follow it — and they must never both be on screen. They describe adjacent
 * halves of the same journey, so stacking them reads as two things happening
 * when there is one, which is the rule
 * `context/decisions/013-recording-surface.md` set when it refused to render two
 * live timers for one recording.
 *
 * This module is a `.ts` on purpose. `collectCoverageFrom` holds `src/**\/*.ts`
 * at 100% and excludes `.tsx` entirely, so a rule decided inside the component
 * is untested by construction. What to show, when to show it, and which controls
 * are offered live here; the animation and the pixels live in the components.
 *
 * Pure: no I/O, no clock, and no input is ever mutated.
 */

import type { PendingTranscription } from '../../store/pendingTranscriptions';
import type { PipelineJob } from '../../data/pipeline';
import { peekSummary, type PeekSummary } from './activityDrawerState';

/** Copy shown when a failure arrives with no message of its own. */
const GENERIC_FAILURE_DETAIL = 'Something went wrong. Your recording is safe. Try again.';

/**
 * Which controls the pending panel offers.
 *
 * `retry-discard` exists because those two actions are the ONLY path back from a
 * failed take: Retry re-enqueues the WAV already on disk rather than asking the
 * user to speak again, and Discard deletes that audio. Retiring the feed card
 * without carrying them across would make a failed transcription unrecoverable
 * and orphan the recording.
 */
export type PendingPeekControls = 'none' | 'retry-discard' | 'consent-discard';

/** Everything the pending panel renders, resolved from one take. */
export interface PendingPeekContent {
  /** The take to act on — what Retry and Discard are called with. */
  jobId: string;
  status: PendingTranscription['status'];
  /** The status line. */
  label: string;
  /** Second line: the failure reason, or why nothing is happening yet. */
  detail?: string;
  /**
   * Whether to animate an indeterminate indicator.
   *
   * True ONLY while transcription is genuinely running. There is no percentage
   * to show — transcription is whole-file after stop with no live preview (see
   * `context/decisions/002-on-device-transcription.md`) — so the panel reports
   * status rather than progress, and an offline or failed take is not moving at
   * all and must not appear to be.
   */
  indeterminate: boolean;
  controls: PendingPeekControls;
  /** How many other takes are queued behind this one. */
  extraCount: number;
}

/** The resolved occupant of the peek region. */
export type PeekSurface =
  | { kind: 'none' }
  | { kind: 'pending'; content: PendingPeekContent }
  | { kind: 'jobs'; summary: PeekSummary };

/** A take the user has to act on before it can go anywhere. */
function isBlocked(take: PendingTranscription): boolean {
  return take.status === 'failed' || take.status === 'consent';
}

/**
 * The take the panel speaks for.
 *
 * A failed or consent-waiting take outranks a running one regardless of age: the running one will
 * resolve itself, while the failed one is stuck until the user retries or
 * discards it, and a single-occupant surface that showed the self-healing one
 * would hide the only actionable state behind work that needs no attention.
 * Within the same class the newest wins — that is the take the user just made.
 */
export function leadPendingTake(
  pending: readonly PendingTranscription[],
): PendingTranscription | null {
  let lead: PendingTranscription | null = null;
  for (const take of pending) {
    if (!lead) {
      lead = take;
      continue;
    }
    if (isBlocked(take) !== isBlocked(lead)) {
      if (isBlocked(take)) lead = take;
      continue;
    }
    if (take.createdAt > lead.createdAt) lead = take;
  }
  return lead;
}

/** Resolve one take into the panel's status line, detail and controls. */
export function pendingPeekContent(
  take: PendingTranscription,
  extraCount: number,
): PendingPeekContent {
  const base = { jobId: take.jobId, status: take.status, extraCount };
  if (take.status === 'failed') {
    return {
      ...base,
      label: "Couldn't finish this entry",
      detail: take.error ?? GENERIC_FAILURE_DETAIL,
      indeterminate: false,
      controls: 'retry-discard',
    };
  }
  if (take.status === 'consent') {
    return {
      ...base,
      label: 'Waiting for your OK to transcribe',
      detail: 'Your recording is saved. Review cloud transcription to continue.',
      indeterminate: false,
      controls: 'consent-discard',
    };
  }
  if (take.status === 'offline') {
    return {
      ...base,
      label: 'Waiting for a connection',
      detail: "Saved. We'll transcribe this when you're back online.",
      indeterminate: false,
      controls: 'none',
    };
  }
  return {
    ...base,
    label: 'Transcribing your entry…',
    indeterminate: true,
    controls: 'none',
  };
}

/** Pending takes split the way `partitionJobs` splits pipeline jobs. */
export interface PendingCounts {
  /** Takes still moving on their own — transcribing, or held offline. */
  activeCount: number;
  /** Takes needing user action: retry, consent, or discard (the attention badge). */
  failedCount: number;
}

/**
 * Count pending takes for the activity control, so the processing ring and the
 * failure badge account for on-device work the same way they already account
 * for server jobs. Without this a transcription would spin nothing at all.
 */
export function pendingCounts(pending: readonly PendingTranscription[]): PendingCounts {
  let activeCount = 0;
  let failedCount = 0;
  for (const take of pending) {
    if (isBlocked(take)) failedCount += 1;
    else activeCount += 1;
  }
  return { activeCount, failedCount };
}

/** What the activity control announces and badges, across both kinds of work. */
export interface ActivityCounts {
  inFlightCount: number;
  failedCount: number;
  activityCount: number;
}

/**
 * Fold pending takes into the pipeline job counts the activity control already
 * shows.
 *
 * The control is the app's one persistent answer to "is anything happening?", so
 * it has to count on-device transcription as well as server work — otherwise the
 * ring stops spinning for the several seconds after a take when transcription is
 * the ONLY thing running, and a failed take badges nothing once its feed card is
 * gone.
 */
export function activityCounts(
  jobs: { inFlight: readonly PipelineJob[]; failedCount: number },
  pending: readonly PendingTranscription[],
): ActivityCounts {
  const takes = pendingCounts(pending);
  const inFlightCount = jobs.inFlight.length + takes.activeCount;
  const failedCount = jobs.failedCount + takes.failedCount;
  return { inFlightCount, failedCount, activityCount: inFlightCount + failedCount };
}

/**
 * Decide the peek region's single occupant.
 *
 * Recording outranks everything: while a take is live the docked recording sheet
 * owns the full-width role. A pending take then outranks the pipeline jobs
 * because it is the newer half of the same journey and the only half that can
 * need the user; the jobs stay reachable through the activity button's drawer.
 */
export function resolvePeekSurface(args: {
  pending: readonly PendingTranscription[];
  jobs: readonly PipelineJob[];
  isRecording: boolean;
}): PeekSurface {
  const { pending, jobs, isRecording } = args;
  if (isRecording) return { kind: 'none' };

  const lead = leadPendingTake(pending);
  if (lead) return { kind: 'pending', content: pendingPeekContent(lead, pending.length - 1) };

  // peekSummary is null for exactly the empty-queue case, which is the whole of
  // what `shouldShowPeek` would add here now that recording is handled above —
  // so checking both would leave a branch that cannot be reached.
  const summary = peekSummary(jobs);
  if (!summary) return { kind: 'none' };
  return { kind: 'jobs', summary };
}
