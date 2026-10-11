import type { RecordRefusal } from '../recording/RecordingProvider';
import { MIC_DENIED_ERROR } from '../../services/recordingFlowMessages';

/** What a screen reader hears for MIC_DENIED_ERROR: the grant row's point, since the raw error is
 *  never on screen. */
export const MIC_DENIED_ANNOUNCEMENT = 'GoodParts needs the microphone to record.';

/** The words for the status RecordHeroFooter shows: the error when there is one, else the hint,
 *  as the footer picks. Null when it shows nothing. */
export function recordStatusAnnouncement(
  error: string | null | undefined,
  hint: string | null | undefined,
): string | null {
  if (error === MIC_DENIED_ERROR) return MIC_DENIED_ANNOUNCEMENT;
  return error || hint || null;
}

/**
 * How a record tap went: `dispatched` from beginRecord's onStart (a start went to the recorder,
 * which can still fail as it settles), or the gate that refused it, from beginRecord's onRefused
 * (RecordRefusal).
 */
export type RecordTapOutcome = 'dispatched' | RecordRefusal;

/** What the recording flow shows in a render after a tap. */
export interface RecordFlowAfterTap {
  /** The status RecordHeroFooter shows (recordStatusAnnouncement), or null. */
  status: string | null;
  recording: boolean;
  /** A start is dispatched or a take is recording. */
  takeInFlight: boolean;
}

export interface RecordTapAnnouncement {
  /** What to speak now, or null. */
  say: string | null;
  /** Whether a status arriving later can still answer the tap. */
  keepListening: boolean;
}

const SAY_NOTHING: RecordTapAnnouncement = { say: null, keepListening: false };

/**
 * What a screen reader should hear about a record tap, given the recording flow in a render
 * after it (GOO-726). A start can be blocked without opening the RecordingSheet, and its status
 * is then the only feedback, which drawn text alone gives no one who cannot see it. `said` is
 * what was already spoken for this tap, if anything.
 *
 * - Once the take is recording, nothing: RecordingSheet is a started take's feedback, and a
 *   later hint (the time limit, an auto-stop) does not answer the tap.
 * - Refused by the paywall, nothing: the paywall is the feedback and raises no status, so any
 *   status in that render is one an earlier take left (an auto-stop's hint, a failed save's
 *   error). Spoken, it would talk over the paywall (PR #554).
 * - A status: speak it, unless those words were already spoken for this tap. For the voice
 *   model's refusal, and for the recording kill switch's (`paused`, GOO-1019), that is the render
 *   right after the tap, where the provider puts the refusal's status (the model's, or
 *   RECORDING_PAUSED_MESSAGE), so a second tap refused the same way is spoken again even though
 *   the status did not change. For a dispatched start it is the error a failed start reports, or, while the start is
 *   still in flight, one an older take left as it ended (a failed save's error, an auto-stop's
 *   hint). That one is not the start's answer, so the start's own failure after it is still heard
 *   (GOO-732).
 * - A dispatched start keeps listening while it is in flight, and stops once it settles, with or
 *   without something to say (a start cancelled while the mic opens), so a status raised after
 *   that is not taken for its answer. Every other tap is answered in the render after it.
 */
export function afterRecordTap(
  outcome: RecordTapOutcome,
  flow: RecordFlowAfterTap,
  said: string | null = null,
): RecordTapAnnouncement {
  if (flow.recording || outcome === 'paywall') return SAY_NOTHING;
  // 'model' and 'paused' raise a status in the same render and are answered there; only a
  // dispatched start can be answered later.
  return {
    say: flow.status !== said ? flow.status : null,
    keepListening: outcome === 'dispatched' && flow.takeInFlight,
  };
}

/** What the recording flow shows in the render where a stopped take reports a failed save. */
export interface RecordFlowAfterFailedSave {
  /** The flow's own error (useRecordingFlow), not the provider's mergedError: recording.ts puts a
   *  failed save's error there, just before it reports the save, and only while that take still
   *  owns the session. */
  error: string | null;
  /** A start is dispatched or a take is recording. */
  takeInFlight: boolean;
  /** The reflect modal shows the error in InlineError, which is a live region on Android. */
  shownInLiveRegion: boolean;
  /** AppState is 'active'. */
  appActive: boolean;
}

export interface FailedSaveAnnouncement {
  /** What to speak now, or null. */
  say: string | null;
  /** Whether to ask again when the app comes back to the foreground. */
  waitForForeground: boolean;
}

const LET_IT_GO: FailedSaveAnnouncement = { say: null, waitForForeground: false };

/**
 * What a screen reader hears when a stopped take's save fails (GOO-732). The rules, in order:
 * - A take in flight: say nothing. The newer tap hears whatever this render shows (afterRecordTap),
 *   on its screen, or on RecordingProvider once that screen has gone, or for a start adopted after
 *   App Lock (useOrphanedStartAnnouncement).
 * - Nothing on screen: say nothing. A superseded take shows no error.
 * - An Android live region already reads it: say nothing.
 * - The app is away: wait.
 * - Otherwise: speak what the footer shows.
 */
export function afterFailedSave(flow: RecordFlowAfterFailedSave): FailedSaveAnnouncement {
  const status = recordStatusAnnouncement(flow.error, null);
  if (flow.takeInFlight || status === null || flow.shownInLiveRegion) return LET_IT_GO;
  if (!flow.appActive) return { say: null, waitForForeground: true };
  return { say: status, waitForForeground: false };
}
