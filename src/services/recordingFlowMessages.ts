import { RECORDING_MAX_DURATION_SEC } from './recordingUtils';

/**
 * UI message classification for a recording event. Auto-stops aren't
 * always failures — a 30 minute cap with a successful transcription is
 * a "soft hint", not an error.
 */
export interface RecordingFlowMessage {
  hint: string | null;
  error: string | null;
}


/**
 * Decide whether an auto-stop result should surface as a soft hint, a
 * hard error, or nothing. A successful transcription (result non-null)
 * always becomes a hint regardless of reason.
 */
export function messageForAutoStop(
  reason: 'capped' | 'backgrounded',
  hasResult: boolean
): RecordingFlowMessage {
  if (hasResult) {
    // The entry is transcribed + saved in the BACKGROUND after an auto-stop, so
    // at this point it's captured but not yet saved — surface a pending "saving"
    // hint rather than claiming success prematurely.
    return {
      hint: reason === 'capped'
        ? `Reached the ${Math.round(RECORDING_MAX_DURATION_SEC / 60)} minute limit — saving your entry…`
        : 'Recording stopped when the app went to the background — saving your entry…',
      error: null,
    };
  }
  return {
    hint: null,
    error: reason === 'capped'
      ? `Reached the ${Math.round(RECORDING_MAX_DURATION_SEC / 60)} minute limit but transcription failed.`
      : 'Recording stopped when the app went to the background and transcription failed.',
  };
}

/**
 * Format the soft warning that fires once when a recording approaches
 * the hard cap. Always renders at least "1 min" to avoid a confusing
 * "0 min" hint right before the cap.
 */
export function formatApproachingLimitMessage(secondsRemaining: number): string {
  const mins = Math.max(1, Math.round(secondsRemaining / 60));
  const total = Math.round(RECORDING_MAX_DURATION_SEC / 60);
  return `Heads up — about ${mins} min until the ${total} minute limit.`;
}

/** Format a seconds count as M:SS for the recording timer display. */
export function formatRecordingDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Returned when no recording is active — keeps the type stable for callers.
 * Returns a fresh object every call so accidental mutation by one caller
 * can't poison the next. */
export function emptyFlowMessage(): RecordingFlowMessage {
  return { hint: null, error: null };
}
