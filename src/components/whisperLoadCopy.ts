export const MODEL_SIZE_LABEL = '488 MB';

/** Returns the title text for the Whisper model loading screen. */
export function whisperLoadTitle(isError: boolean): string {
  return isError ? 'Could not prepare voice model' : 'Setting up for the first time';
}

/** Returns the detail text for the Whisper model loading screen. */
export function whisperLoadDetail(phase: string, error?: string): string {
  if (phase === 'error') return error || 'The download could not finish.';
  if (phase === 'checking') return 'Checking your device for the voice model.';
  if (phase === 'initializing') return 'Loading the English voice model.';
  return `Downloading the English voice model — ${MODEL_SIZE_LABEL}. This happens once, then everything runs on your device.`;
}

/** Returns the progress label for the given phase and percent. */
export function whisperProgressLabel(phase: string, percent: number): string {
  return phase === 'downloading' ? `${percent}%` : 'Loading';
}

/** Clamps progress to [0,1] and returns percent. */
export function clampedPercent(progress: number): number {
  return Math.round(Math.min(Math.max(progress, 0), 1) * 100);
}
