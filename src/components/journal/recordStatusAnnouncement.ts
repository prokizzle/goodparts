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
 * How a record tap went: `refused` when beginRecord returns false (no take was dispatched: the
 * voice model is not ready, or the paywall or the consent sheet opened), or `dispatched` from
 * beginRecord's onStart (a start went to the recorder, which can still fail as it settles). A take
 * the consent sheet held is refused on the tap, then dispatched if the sheet's Accept starts it.
 */
export type RecordTapOutcome = 'refused' | 'dispatched';

export interface RecordTapAnnouncement {
  /** What to speak now, or null. */
  say: string | null;
  /** Whether a status arriving later still answers the tap. */
  keepListening: boolean;
}

/**
 * What a screen reader should hear about a record tap, given the recording flow's status in a
 * render after it (GOO-726). A start can be blocked without opening the RecordingSheet, and its
 * status is then the only feedback, which drawn text alone gives no one who cannot see it.
 *
 * - Once the take is recording, nothing: RecordingSheet is a started take's feedback, and a
 *   later hint (the time limit, an auto-stop) does not answer the tap.
 * - A status: speak it and stop listening. For a refused start that is the render right after
 *   the tap, which is where the provider puts a refusal's status, so a second tap refused the
 *   same way is spoken again even though the status did not change.
 * - No status: a refused start is done (the paywall or the consent sheet is its feedback, and
 *   Accept reports the held take as dispatched); a dispatched one keeps listening for the error
 *   a failed start reports when it settles.
 */
export function afterRecordTap(
  outcome: RecordTapOutcome,
  status: string | null,
  recording: boolean,
): RecordTapAnnouncement {
  if (recording) return { say: null, keepListening: false };
  if (status !== null) return { say: status, keepListening: false };
  return { say: null, keepListening: outcome === 'dispatched' };
}
