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

import {
  TRANSCRIPT_TOO_SHORT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE,
} from '../../services/transcriptAdmission';
import {
  DELETE_ENTRY_COPY,
  DELETE_ENTRY_COPY_REVIEWED,
  entryDeletedTakePurge,
  entryDeletingTakeMessage,
} from '../journal/deleteEntryCopy';
import { isEntryDeletingCard } from '../../services/entryDeletingRefusal';
import {
  TRANSCRIPTION_OFFLINE_DETAIL,
  TRANSCRIPTION_OFFLINE_LABEL,
  TRANSCRIPTION_PAUSED_DETAIL,
  TRANSCRIPTION_PAUSED_LABEL,
} from '../../services/recordingFlowMessages';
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
 *
 * `discard-only` and `dismiss` both belong to a take whose audio is already gone,
 * so neither offers Retry. They differ in what is left to clean up: `dismiss`
 * only retires the in-memory card, so it is correct only when the durable
 * record went with the audio. When the record survived, Discard has to stay on
 * offer — it is the only caller of `discardTranscription`, and without it the
 * record would sit in AsyncStorage counting as a pending take and replaying on a
 * later session.
 */
export type PendingPeekControls =
  | 'none'
  | 'retry-discard'
  | 'consent-discard'
  | 'discard-only'
  | 'dismiss';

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

/**
 * How much of a thin take's cleanup actually completed.
 *
 * `clean` — the WAV and the durable job record are both gone. Nothing is left to
 * act on, so this is a normal outcome the user acknowledges rather than a
 * failure.
 * `stuck` — the WAV is gone but the record survived. Still a failure: something
 * has to remove that record, or it counts as a pending take forever.
 *
 * One classifier for one question, because the answer drives both the controls
 * the panel offers and whether the take badges the activity button. Deriving it
 * twice is how those two disagreed.
 */
export type ThinTakePurge = 'clean' | 'stuck';

/** Classify a take's purge state, or null when it is not a purged thin take. */
export function thinTakePurge(take: PendingTranscription): ThinTakePurge | null {
  if (take.status !== 'failed') return null;
  if (take.error === TRANSCRIPT_TOO_SHORT_MESSAGE) return 'clean';
  if (take.error === TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE) return 'stuck';
  return null;
}

/** A take the user has to act on before it can go anywhere. */
function isBlocked(take: PendingTranscription): boolean {
  return take.status === 'failed' || take.status === 'consent' || take.status === 'stranded';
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

/**
 * A failed take's detail line. One held as entry_deleting keeps the refusal as its error, which is
 * what names it to the delete plan (isEntryDeletingCard), and shows the reviewed words instead
 * (GRK-17); unreviewed, the line it showed before.
 */
function failedTakeDetail(take: PendingTranscription): string {
  const held = isEntryDeletingCard(take) ? entryDeletingTakeMessage(DELETE_ENTRY_COPY_REVIEWED) : null;
  return held ?? take.error ?? GENERIC_FAILURE_DETAIL;
}

/** Resolve one take into the panel's status line, detail and controls. */
export function pendingPeekContent(
  take: PendingTranscription,
  extraCount: number,
): PendingPeekContent {
  const base = { jobId: take.jobId, status: take.status, extraCount };
  if (take.status === 'failed') {
    // Neither purge state leaves anything to re-transcribe: the audio is gone either
    // way, so Retry could only fail. They diverge on what remains to clean up — see
    // `PendingPeekControls`.
    // A take whose entry was deleted reads the same way, with its own label (GOO-1040).
    const deleted = entryDeletedTakePurge(take);
    const purge = thinTakePurge(take) ?? deleted;
    return {
      ...base,
      label: deleted
        ? DELETE_ENTRY_COPY.takeEntryDeletedLabel
        : purge
          ? 'Nothing to work with yet'
          : "Couldn't finish this entry",
      detail: failedTakeDetail(take),
      indeterminate: false,
      controls: purge === 'clean' ? 'dismiss' : purge === 'stuck' ? 'discard-only' : 'retry-discard',
    };
  }
  if (take.status === 'consent') {
    // GOO-918: the panel's inline collection note says why and offers the switch.
    return {
      ...base,
      label: 'Saved on this phone, not sent',
      indeterminate: false,
      controls: 'consent-discard',
    };
  }
  if (take.status === 'stranded') {
    return {
      ...base,
      label: 'Recording saved on this device',
      detail: 'This recording is unavailable to the current account. Switch accounts or discard it.',
      indeterminate: false,
      controls: 'discard-only',
    };
  }
  if (take.status === 'offline' || take.status === 'paused') {
    // Both hold a cloud take, audio kept, until something outside the app comes back: the network,
    // or cloud transcription itself (the cloud_voice kill switch, GOO-1019). Neither is moving.
    const paused = take.status === 'paused';
    return {
      ...base,
      label: paused ? TRANSCRIPTION_PAUSED_LABEL : TRANSCRIPTION_OFFLINE_LABEL,
      detail: paused ? TRANSCRIPTION_PAUSED_DETAIL : TRANSCRIPTION_OFFLINE_DETAIL,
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

/**
 * The buttons one `PendingPeekControls` value puts on screen.
 *
 * `primary` is the single filled button, `showDiscard` the ghost one beside it.
 *
 * This lives here rather than in the panel because the panel is a `.tsx`, which
 * `collectCoverageFrom` excludes — a rule spelled as a chain of `controls === ...`
 * comparisons inside the view is untested by construction, and that is how
 * `dismiss` came to be offered for a take whose durable record had survived.
 */
export interface PeekActionSlots {
  primary: 'retry' | 'consent' | 'ok' | null;
  showDiscard: boolean;
}

/** Resolve which buttons a controls value renders. */
export function peekActionSlots(controls: PendingPeekControls): PeekActionSlots {
  switch (controls) {
    case 'retry-discard':
      return { primary: 'retry', showDiscard: true };
    case 'consent-discard':
      return { primary: 'consent', showDiscard: true };
    case 'discard-only':
      return { primary: null, showDiscard: true };
    case 'dismiss':
      return { primary: 'ok', showDiscard: false };
    default:
      return { primary: null, showDiscard: false };
  }
}

/** Pending takes split the way `partitionJobs` splits pipeline jobs. */
export interface PendingCounts {
  /** Takes still moving on their own — transcribing, or held offline or paused. */
  activeCount: number;
  /** Takes needing user action: retry, consent, or discard (the attention badge). */
  failedCount: number;
  /**
   * Takes that finished in a normal outcome and are only waiting to be
   * acknowledged — a cleanly purged thin take.
   *
   * Held apart from `failedCount` on purpose. These carry `status: 'failed'`
   * because nothing was transcribed, but there is no error to attend to and
   * nothing left to clean up, so badging them as needing attention tells the user
   * something is wrong when the app is doing exactly what it should.
   */
  dismissibleCount: number;
}

/**
 * Count pending takes for the activity control, so the processing ring and the
 * failure badge account for on-device work the same way they already account
 * for server jobs. Without this a transcription would spin nothing at all.
 */
export function pendingCounts(pending: readonly PendingTranscription[]): PendingCounts {
  let activeCount = 0;
  let failedCount = 0;
  let dismissibleCount = 0;
  for (const take of pending) {
    if (thinTakePurge(take) === 'clean' || entryDeletedTakePurge(take) === 'clean') dismissibleCount += 1;
    else if (isBlocked(take)) failedCount += 1;
    else activeCount += 1;
  }
  return { activeCount, failedCount, dismissibleCount };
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
  // A dismissible take counts as activity but never as a failure: it is still on
  // screen and still owed a tap, so hiding it from the activity total would make
  // the button claim nothing is happening while the peek panel shows otherwise.
  return {
    inFlightCount,
    failedCount,
    activityCount: inFlightCount + failedCount + takes.dismissibleCount,
  };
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
