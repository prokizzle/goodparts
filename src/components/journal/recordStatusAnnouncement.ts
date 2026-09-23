import type { RecordRefusal } from '../recording/RecordingProvider';

/** The error recording.ts reports when the OS refuses the microphone. RecordHeroFooter shows the
 *  grant row for it instead of its text. */
export const MIC_DENIED_ERROR = 'Microphone permission denied';

/** What a screen reader hears for that error: the grant row's point, since the raw error is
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
 * (RecordRefusal). A take the consent sheet held is refused on the tap, then dispatched if the
 * sheet's Accept starts it.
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
  /** Whether a status arriving later still answers the tap. */
  keepListening: boolean;
}

const SAY_NOTHING: RecordTapAnnouncement = { say: null, keepListening: false };

/**
 * What a screen reader should hear about a record tap, given the recording flow in a render
 * after it (GOO-726). A start can be blocked without opening the RecordingSheet, and its status
 * is then the only feedback, which drawn text alone gives no one who cannot see it.
 *
 * - Once the take is recording, nothing: RecordingSheet is a started take's feedback, and a
 *   later hint (the time limit, an auto-stop) does not answer the tap.
 * - Refused by the paywall or the consent sheet, nothing: the sheet is the feedback, and neither
 *   raises a status, so any status in that render is one an earlier take left (an auto-stop's
 *   hint, a failed save's error). Spoken, it would talk over the sheet (PR #554). Accept reports
 *   the held take as dispatched.
 * - A status: speak it and stop listening. For the voice model's refusal that is the render right
 *   after the tap, where the provider puts the model's status, so a second tap refused the same
 *   way is spoken again even though the status did not change. For a dispatched start it is the
 *   error a failed start reports as it settles.
 * - No status: a dispatched start keeps listening while it is in flight, and stops once it
 *   settles with nothing to say (a start cancelled while the mic opens), so a status raised
 *   after that is not taken for its answer.
 */
export function afterRecordTap(outcome: RecordTapOutcome, flow: RecordFlowAfterTap): RecordTapAnnouncement {
  if (flow.recording || outcome === 'paywall' || outcome === 'consent') return SAY_NOTHING;
  if (flow.status !== null) return { say: flow.status, keepListening: false };
  return { say: null, keepListening: outcome === 'dispatched' && flow.takeInFlight };
}
