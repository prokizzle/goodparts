import { RECORDING_MAX_DURATION_SEC } from './recordingTakeLifecycle';

/** The hint and error the recording flow shows. */
export interface RecordingFlowMessage {
  hint: string | null;
  error: string | null;
}

/** The error recording.ts reports when the OS refuses the microphone. RecordHeroFooter and
 *  RecordModal show the grant row for it instead of its text. */
export const MIC_DENIED_ERROR = 'Microphone permission denied';

/* The kill-switch copy (GOO-1019), approved by Nick on 2026-10-10. Kept together in one place. */

/** A record tap refused because the `recording` kill switch is off. */
export const RECORDING_PAUSED_MESSAGE = 'Recording isn’t available right now. Please try again later.';

/** The pending card for a cloud take held while the `cloud_voice` kill switch is off. */
export const TRANSCRIPTION_PAUSED_LABEL = 'Transcription paused';
export const TRANSCRIPTION_PAUSED_DETAIL = 'Saved. We’ll transcribe this as soon as transcription is back.';

/** The pending card for a cloud take held while the device is offline. */
export const TRANSCRIPTION_OFFLINE_LABEL = 'Waiting for a connection';
export const TRANSCRIPTION_OFFLINE_DETAIL = "Saved. We'll transcribe this when you're back online.";


/** A stopped take whose WAV write or queue persist failed. Nothing was transcribed yet, so the
 *  copy is about saving, whatever the exception said (GOO-754). */
export const SAVE_FAILED_MESSAGE = 'Could not save your recording. Try again.';

/** Failed-card copy when the SAVE (not the transcribe) was refused by the server's free-trial gate.
 *  The take is safely on disk: the user subscribes, then taps Retry. */
export const SAVE_GATE_MESSAGE = "You're out of free entries. Subscribe, then tap Retry to save this one.";

/** The iPhone card for the same refusal (goodparts-7sf, decision 042). iPhone has no free entries:
 *  the store's 3-day trial replaced them, so a take reaches the server's backstop only when it got
 *  past a RevenueCat outage. "Subscribe" covers starting the trial, which is a subscription; the
 *  paywall itself offers the trial when this account can start it. Android too since goodparts-91h;
 *  the line above is left for a platform without a store. */
export const STORE_TRIAL_SAVE_GATE_MESSAGE =
  'Saving this entry needs GoodParts Pro. Your recording is safe: subscribe, then tap Retry.';

/** Failed-card copy when the save was refused by the server's daily cap, 50 new entries a day
 *  (`c_daily_limit` in submit_entry and submit_audio_entry). Subscribers reach it too, so it never
 *  mentions free entries or subscribing (GOO-764). The take is safely on disk for tomorrow. */
export const DAILY_LIMIT_MESSAGE =
  "You've reached today's limit of 50 entries. Your recording is safe. Tap Retry tomorrow to save it.";

/** A take the server still refused as over the free trial after the app waited for a purchase the
 *  device already holds to reach it (GOO-764). The WAV is kept, and Retry admits it once the
 *  server has the purchase, so the copy asks for a Retry and never offers the paywall. */
export const PURCHASE_UNCONFIRMED_MESSAGE =
  'Your purchase is still being confirmed. Your recording is safe. Tap Retry in a moment to save it.';

export type AutoStopReason = 'capped' | 'backgrounded' | 'interrupted';

/**
 * Why a take stopped on its own, shown once it is queued. The entry is transcribed and saved in
 * the BACKGROUND after an auto-stop, so it is captured but not yet saved: a pending "saving" hint
 * rather than a premature success. A failed save shows its own error instead (GOO-731).
 */
export function autoStopHint(reason: AutoStopReason): string {
  if (reason === 'capped') {
    return `Reached the ${Math.round(RECORDING_MAX_DURATION_SEC / 60)} minute limit. Saving your entry…`;
  }
  // GOO-500: another app took the microphone (phone call, assistant).
  if (reason === 'interrupted') {
    return 'Recording was interrupted by another app using the microphone. Saving what was captured…';
  }
  return 'Recording stopped because GoodParts was interrupted. Saving your entry…';
}

/**
 * Format the soft warning that fires once when a recording approaches
 * the hard cap. Always renders at least "1 min" to avoid a confusing
 * "0 min" hint right before the cap.
 */
export function formatApproachingLimitMessage(secondsRemaining: number): string {
  const mins = Math.max(1, Math.round(secondsRemaining / 60));
  const total = Math.round(RECORDING_MAX_DURATION_SEC / 60);
  return `Heads up: about ${mins} min until the ${total} minute limit.`;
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
