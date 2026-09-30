/**
 * Pure policy for a live recording: its duration, app-state interruption grace,
 * and audio-focus outcomes. Keeping it independent of native APIs makes each
 * branch coverable without a device.
 */

/** Hard upper bound for a single recording. Whisper memory + transcription
 * latency degrade past this point, and journal entries longer than this are
 * almost always an unattended-recorder scenario. */
export const RECORDING_MAX_DURATION_SEC = 30 * 60;

/** When to surface a soft warning to the user so they can wrap up before
 * the hard cap auto-stops them. */
export const RECORDING_WARN_THRESHOLD_SEC = 25 * 60;

export type RecordingDurationState = 'ok' | 'warning' | 'capped';

/** Classify a recording's running duration for the UI and timer. */
export function classifyRecordingDuration(
  durationSec: number,
  warnAt: number = RECORDING_WARN_THRESHOLD_SEC,
  capAt: number = RECORDING_MAX_DURATION_SEC,
): RecordingDurationState {
  if (durationSec >= capAt) return 'capped';
  if (durationSec >= warnAt) return 'warning';
  return 'ok';
}

/** Seconds remaining until the hard cap; never negative. */
export function secondsUntilCap(
  durationSec: number,
  capAt: number = RECORDING_MAX_DURATION_SEC,
): number {
  return Math.max(0, capAt - durationSec);
}

/** Focus change types emitted by modules/audio-focus (Android only). */
export type AudioFocusChangeType =
  | 'loss'
  | 'transient-loss'
  | 'transient-loss-duck'
  | 'gain'
  | 'silenced';

/**
 * What a running take should do on an audio-focus change. A phone call DURING a
 * take surfaces as transient loss and a media app grabbing full focus as loss —
 * both silence the mic at the HAL, so keeping the take running would only
 * produce a silent WAV with no explanation. 'silenced' is the recording-config
 * callback reporting our capture client silenced (API 29+): it covers the
 * call-BEFORE-take ordering, where the focus request is denied outright and no
 * loss event can ever fire. Ducking affects playback volume, not capture, and
 * gain means focus came back; neither ends the take.
 */
export function audioFocusStopAction(type: string): 'stop' | 'none' {
  return type === 'loss' || type === 'transient-loss' || type === 'silenced' ? 'stop' : 'none';
}

/**
 * Why a stop-worthy focus change ended a take. Android 10+ silences the mic of an app the user
 * left, so a 'silenced' while a departure is marked is the user leaving. A call or another
 * app's focus loss stays an interruption, departed or not (GOO-742).
 */
export function focusStopReason(type: string, departed: boolean): 'backgrounded' | 'interrupted' {
  return type === 'silenced' && departed ? 'backgrounded' : 'interrupted';
}

export type AppStateLike = 'active' | 'background' | 'inactive' | string;

/**
 * Decide whether an AppState transition should auto-stop an in-flight recording. Gates on `next`
 * because Android can start at `unknown`; requiring `prev === 'active'` would skip its first real
 * background transition. The no-op guard prevents duplicate AppState events stopping a take.
 */
export function shouldStopRecordingOnAppState(
  prev: AppStateLike,
  next: AppStateLike,
  isRecording: boolean,
): boolean {
  if (!isRecording || next === prev) return false;
  return next === 'background' || next === 'inactive';
}

/**
 * Android's `onHostPause` reports `background` for permission, sign-in, billing, and share
 * sheets. A visible sheet is still recording, so the 10-second grace (GOO-482/GOO-742) avoids
 * stopping a take until that pause is a real departure. PCM chunks, not JS timers, enforce it.
 */
export const ANDROID_AUTO_STOP_GRACE_MS = 10_000;

/** Only Android gets an AppState interruption grace period. */
export function appStateAutoStopGraceMs(os: string): number {
  return os === 'android' ? ANDROID_AUTO_STOP_GRACE_MS : 0;
}

export type AutoStopAction = 'none' | 'stop' | 'arm' | 'cancel';

/**
 * What the AppState listener should do on a transition. On Android a return after its full grace
 * stops immediately because JS timers may have been paused while the app was away; a quicker
 * return cancels the pending departure. Kept pure so this device-sensitive debounce is covered.
 */
export function appStateAutoStopAction(
  prev: AppStateLike,
  next: AppStateLike,
  isRecording: boolean,
  hasPendingStop: boolean,
  graceMs: number,
  awayMs: number,
): AutoStopAction {
  if (hasPendingStop && next === 'active') return awayMs >= graceMs ? 'stop' : 'cancel';
  if (!shouldStopRecordingOnAppState(prev, next, isRecording)) return 'none';
  if (graceMs <= 0) return 'stop';
  return hasPendingStop ? 'none' : 'arm';
}

/**
 * The start commit compares AppState with the state at the tap: leaving while the mic prepares
 * counts even before its listener exists. The exception is iOS returning from the start's own
 * permission prompt, which remains `inactive` after preparation (GOO-747).
 */
export function startAppStateBaseline<T extends AppStateLike>(atTap: T, afterPrepare: T): T {
  return afterPrepare === 'inactive' ? afterPrepare : atTap;
}

/** Whole seconds between wall-clock times; a backwards clock never produces negative duration. */
export function elapsedSeconds(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / 1000));
}

export type LiveTakeDeadline = 'none' | 'departed' | 'capped';

/**
 * Enforce departure grace and duration cap by wall clock. Android can pause JS timers while PCM
 * chunks still arrive, so this branch prevents an away or Eyes-closed take running past either
 * deadline (GOO-742). A departure wins ties, preserving the cut where the app was left.
 */
export function liveTakeDeadline(
  nowMs: number,
  startedAtMs: number,
  departedAtMs: number | null,
  graceMs: number,
): LiveTakeDeadline {
  const capDue = startedAtMs + RECORDING_MAX_DURATION_SEC * 1000;
  const departureDue = departedAtMs === null ? Infinity : departedAtMs + graceMs;
  if (nowMs < Math.min(capDue, departureDue)) return 'none';
  return departureDue <= capDue ? 'departed' : 'capped';
}
