import { CONSENT_WITHDRAWN_MESSAGE, isProcessingWithdrawnRefusal } from './consentGate';

/** Mic capture format: 16 kHz, 16-bit, mono — what the WAV is built at and what
 *  whisper expects. One sample is two bytes, so bytes ÷ 32 000 = seconds. */
export const PCM_SAMPLE_RATE = 16000;
const PCM_BYTES_PER_SECOND = PCM_SAMPLE_RATE * 2;

/** Milliseconds of audio one PCM buffer of `bufferBytes` holds at the capture format. */
export function pcmBufferDurationMs(bufferBytes: number): number {
  return (bufferBytes / PCM_BYTES_PER_SECOND) * 1000;
}

/** The buffer size that has shipped on iOS (512 ms) — unchanged by GOO-483. */
export const DEFAULT_PCM_BUFFER_BYTES = 16 * 1024;

/**
 * Android buffer size (64 ms). @fugood/react-native-audio-pcm-stream's Android module
 * (RNLiveAudioStreamModule.java) discards the first TWO buffers after start() "to
 * eliminate click sound" and its stop() is a void flag-set, so the read in flight when
 * JS stops is emitted after stop() has resolved. With the iOS-sized 16 KiB buffer that
 * was 1.0 s of head loss and up to 0.5 s of tail clip on every take; at 2 KiB it is
 * ~0.13 s and ~0.06 s (GOO-483). The module clamps to AudioRecord.getMinBufferSize,
 * so a device with a larger minimum still gets its minimum.
 */
export const ANDROID_PCM_BUFFER_BYTES = 2048;

/**
 * How long JS keeps listening after the native stop() resolves on Android, so the
 * in-flight buffer is kept rather than emitted to no listener — and so the recording
 * thread's `recorder.release(); recorder = null` has run before a new take can
 * init() a fresh AudioRecord into the same field (the stop→start race).
 */
export const ANDROID_PCM_STOP_DRAIN_MS = 300;

export interface PcmCaptureTuning {
  bufferSize: number;
  stopDrainMs: number;
}

/** Per-OS capture tuning. Pure: the caller passes `Platform.OS`. */
export function pcmCaptureTuning(os: string): PcmCaptureTuning {
  if (os === 'android') {
    return { bufferSize: ANDROID_PCM_BUFFER_BYTES, stopDrainMs: ANDROID_PCM_STOP_DRAIN_MS };
  }
  return { bufferSize: DEFAULT_PCM_BUFFER_BYTES, stopDrainMs: 0 };
}

/** Shown when the native mic stream cannot be initialised. */
export const PCM_INIT_FAILED_MESSAGE =
  'Could not start recording. The microphone is unavailable right now. Please try again.';

/**
 * Narrow an unknown caught value to a user-facing string. Falls back when the value
 * can't be coerced to a meaningful message. Server refusals are translated here so a
 * withdrawn account does not see the raw policy code.
 */
export function normalizeRecordingError(error: unknown, fallback: string): string {
  if (isProcessingWithdrawnRefusal(error)) return CONSENT_WITHDRAWN_MESSAGE;
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error.length > 0) return error;
  return fallback;
}

export interface WhisperTranscriptionResult {
  result?: string;
  text?: string;
}

/**
 * Strip whisper.cpp's non-speech annotations. A transcript that is ONLY such markers
 * means nothing was said, so it collapses to an empty string.
 */
export function stripNonSpeechMarkers(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Select the first transcription field containing speech after marker removal. */
export function extractTranscription(
  result: WhisperTranscriptionResult | null | undefined
): string {
  if (!result) return '';
  const candidates = [result.result, result.text];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const cleaned = stripNonSpeechMarkers(candidate);
      if (cleaned) return cleaned;
    }
  }
  return '';
}
