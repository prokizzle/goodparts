import type { WhisperPrepState } from '../../hooks/whisperPrepUtils';

/** Clamp a [0,1] progress fraction to an integer percent. */
function clampedPercent(progress: number): number {
  return Math.round(Math.min(Math.max(progress, 0), 1) * 100);
}

export interface RecordModelStatus {
  /** The on-device voice model is downloaded + initialized; recording can start. */
  ready: boolean;
  /** Informational line shown while the model is still preparing (no hard failure). */
  hint: string | null;
  /** Retry-able error line shown when preparation failed. */
  error: string | null;
}

const PREPARE_FAILED =
  'Couldn’t prepare the voice model. Tap the mic to retry (Wi‑Fi recommended).';
const GETTING_READY = 'Getting your voice model ready…';

/**
 * Map whisper-prep state to what the record affordance should surface. Recording is
 * gated on `ready`; until then a mic tap shows `hint`/`error` instead of starting a
 * take (a failed prep offers Retry). This is the non-blocking replacement for the old
 * full-screen download gate: the rest of the app stays usable and the model finishes
 * in the background, so a prep failure is never an App-Review dead end (Guideline 2.1).
 */
export function recordModelStatus(state: WhisperPrepState): RecordModelStatus {
  switch (state.phase) {
    case 'ready':
      return { ready: true, hint: null, error: null };
    case 'error':
      return { ready: false, hint: null, error: PREPARE_FAILED };
    case 'downloading':
      return {
        ready: false,
        hint: `Preparing your voice model… ${clampedPercent(state.progress)}%`,
        error: null,
      };
    default: // idle | checking | initializing
      return { ready: false, hint: GETTING_READY, error: null };
  }
}
