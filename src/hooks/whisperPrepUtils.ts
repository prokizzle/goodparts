export type WhisperPrepPhase = 'idle' | 'checking' | 'downloading' | 'initializing' | 'ready' | 'error';

export interface WhisperPrepState {
  phase: WhisperPrepPhase;
  progress: number;
  error?: string;
}

/** Returns the initial prep state based on whether the hook is enabled. */
export function initialWhisperPrepState(enabled: boolean): WhisperPrepState {
  return {
    phase: enabled ? 'checking' : 'idle',
    progress: 0,
  };
}

/** Returns the next state when already downloaded — skip to initializing. */
export function downloadedWhisperState(): WhisperPrepState {
  return { phase: 'initializing', progress: 1 };
}

/** Returns the next state after prep completes successfully. */
export function readyWhisperState(): WhisperPrepState {
  return { phase: 'ready', progress: 1 };
}

/** Returns an error state with the given message. */
export function errorWhisperState(message: string): WhisperPrepState {
  return { phase: 'error', progress: 0, error: message };
}

export type WhisperReleaseAction = 'none' | 'release' | 'arm' | 'cancel';

/**
 * What an AppState listener should do about releasing the ~148MB whisper
 * model on a transition, given whether a deferred release is already armed
 * (an unfired grace timer OR a busy retry poll — both just mean "don't start
 * another one") and how long the grace window is. Mirrors appStateAutoStopAction's
 * shape (recordingUtils.ts), which exists because Android's 'background' fires
 * on any transient Activity pause (a permission dialog, the Play Billing
 * sheet, the share sheet), not just a real departure — releasing (and later
 * re-initializing) the model on every one of those would be constant,
 * pointless thrash (GOO-682 review).
 *
 * Deliberately DIFFERENT from appStateAutoStopAction on one point: that
 * function gives iOS a 0ms grace because 'inactive' vs 'background' is
 * already meaningful for recording SAFETY there (Decision 013) — a call or
 * Control Center pull must stop the mic now. That reasoning does not carry
 * over to freeing memory: the same iOS interruptions are common and brief,
 * so a real (non-zero) grace applies on both platforms here, or every
 * Control Center pull pays a full native model teardown + reinit.
 */
export function whisperReleaseAction(
  prev: string,
  next: string,
  hasPendingRelease: boolean,
  graceMs: number
): WhisperReleaseAction {
  if (hasPendingRelease && next === 'active') return 'cancel';
  if (next === prev || (next !== 'background' && next !== 'inactive')) return 'none';
  if (hasPendingRelease) return 'none';
  return graceMs <= 0 ? 'release' : 'arm';
}
