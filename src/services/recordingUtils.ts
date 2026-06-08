export const WHISPER_MODEL_FILENAME = 'ggml-small.en.bin';
export const WHISPER_MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL_FILENAME}`;
export const WHISPER_MODEL_BYTES = 487601967;
export const WHISPER_DOWNLOAD_STATE = 'download-state.json';

/** Clamp a fraction to [0,1]. */
export function clampFraction(fraction: number): number {
  return Math.min(Math.max(fraction, 0), 1);
}
