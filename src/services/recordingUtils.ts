// base.en (≈148 MB) over small.en (≈488 MB): the large first-run download was the
// single biggest reliability risk — timeouts + OOM on cellular/low-RAM devices and a
// dead-end during App Review (Guideline 2.1). base.en downloads ~3.3x faster/more
// reliably with accuracy that stays strong for English journaling.
export const WHISPER_MODEL_FILENAME = 'ggml-base.en.bin';
// Pin to an immutable commit SHA, NOT `main`. whisper.cpp periodically re-uploads
// its ggml files, which changes their byte size. The download cache is validated
// by exact size (`info.size === WHISPER_MODEL_BYTES`), so when `main` moves the
// on-disk file no longer matches and the model silently re-downloads on every
// launch. Pinning the revision freezes both the URL and the expected bytes.
export const WHISPER_MODEL_REVISION = '5359861c739e955e79d9a303bcbc70fb988958b1';
export const WHISPER_MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${WHISPER_MODEL_REVISION}/${WHISPER_MODEL_FILENAME}`;
// Exact Content-Length of ggml-base.en.bin at the pinned revision. The download
// cache + post-download integrity check both validate against this exact value.
export const WHISPER_MODEL_BYTES = 147964211;
export const WHISPER_DOWNLOAD_STATE = 'download-state.json';

// --- Whisper model download retry (GOODPARTS-IOS-12) -----------------------
// Hugging Face's CDN intermittently answers the model GET with a transient 5xx /
// gateway timeout (a 504 was the observed first-run failure). A single-attempt
// download then dead-ends the entire onboarding — the exact App Review 2.1 risk.
// A small BOUNDED retry with exponential backoff + full jitter clears the
// overwhelming majority of these without hammering the origin.

/** Total download attempts (initial try + retries) before surfacing an error. */
export const WHISPER_DOWNLOAD_MAX_ATTEMPTS = 4;
/** First-retry backoff; doubles each attempt, capped at the max below. */
export const WHISPER_DOWNLOAD_BACKOFF_BASE_MS = 1000;
/** Ceiling for a single backoff wait so a stuck origin can't wedge onboarding. */
export const WHISPER_DOWNLOAD_BACKOFF_MAX_MS = 15000;

/**
 * Whether an HTTP status from a COMPLETED download is transient and worth
 * retrying. `downloadAsync()` RESOLVES (does not reject) on non-2xx and writes
 * the error-page body to disk, so the caller must inspect the status itself.
 * Retries gateway/server errors (5xx), request timeout (408), too-early (425),
 * rate-limit (429), and range-not-satisfiable (416); everything else
 * (2xx/3xx/other 4xx) is treated as terminal.
 *
 * 416 is included because it is the signature of a resume sent with stale/invalid
 * resumeData: the caller drops resumeData and restarts fresh on any non-2xx, so a
 * 416 is recoverable by a clean re-download rather than a dead-end.
 */
export function isTransientHttpStatus(status: number): boolean {
  if (status === 408 || status === 416 || status === 425 || status === 429) return true;
  return status >= 500 && status <= 599;
}

// Substrings that mark a THROWN download rejection as a transient network fault.
// Matched case-insensitively against the error message. Covers the wrapped
// NSError descriptions RN surfaces on iOS ("Could not connect to the server.",
// "A server with the specified hostname could not be found.", "The network
// connection was lost.") and the java.net forms on Android ("Failed to connect
// to …", "Unable to resolve host …"). The `connect` STEM (not `connection`) is
// deliberate: it also matches "could not connect to" / "cannot connect to host".
const RETRYABLE_DOWNLOAD_ERROR_PATTERNS = [
  'network request failed',
  'connect', // connection / could not connect to / cannot connect to host
  'econnreset',
  'econnrefused',
  'socket',
  'timeout',
  'timed out',
  'gateway',
  'hostname',
  'resolve host', // Android DNS failure ("Unable to resolve host")
  'could not be found', // iOS NSURLErrorCannotFindHost
  'dns',
  'offline', // "The Internet connection appears to be offline."
  // A completed-but-wrong-size body: re-downloading fresh usually clears it.
  'the voice model download was incomplete',
];

/**
 * Decide whether a THROWN download error (a rejected `downloadAsync()`/native
 * fault) is transient and worth retrying. Unknown/fatal errors (e.g. no disk
 * space) return false so the loop surfaces them immediately instead of looping.
 */
export function isRetryableDownloadError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (!message) return false;
  return RETRYABLE_DOWNLOAD_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

/**
 * Keep only a genuine partial download for a range resume. Empty or oversized
 * files cannot be continued safely and must restart from zero.
 */
export function shouldResumeIncompleteDownload(
  downloadedBytes: number,
  expectedBytes: number,
): boolean {
  return downloadedBytes > 0 && downloadedBytes < expectedBytes;
}

/**
 * Exponential backoff (ms) with FULL jitter for the just-failed 1-indexed
 * attempt. Full jitter (a random point in [0, capped]) de-synchronizes a fleet
 * of first-run installs all recovering from the same HF outage, avoiding a
 * thundering-herd retry spike against the origin.
 */
export function whisperDownloadBackoffMs(
  attempt: number,
  random: () => number = Math.random,
  base: number = WHISPER_DOWNLOAD_BACKOFF_BASE_MS,
  max: number = WHISPER_DOWNLOAD_BACKOFF_MAX_MS,
): number {
  const exponential = base * 2 ** (attempt - 1);
  const capped = Math.min(exponential, max);
  return Math.floor(clampFraction(random()) * capped);
}

/** Hard upper bound for a single recording. Whisper memory + transcription
 * latency degrade past this point, and journal entries longer than this are
 * almost always an unattended-recorder scenario. */
export const RECORDING_MAX_DURATION_SEC = 30 * 60;

/** When to surface a soft warning to the user so they can wrap up before
 * the hard cap auto-stops them. */
export const RECORDING_WARN_THRESHOLD_SEC = 25 * 60;

/** Clamp a fraction to [0,1]. */
export function clampFraction(fraction: number): number {
  return Math.min(Math.max(fraction, 0), 1);
}

export type RecordingDurationState = 'ok' | 'warning' | 'capped';

/**
 * Classify a recording's running duration so the UI and timer can decide
 * whether to keep going, warn, or hard-stop. Pure — no native deps.
 */
export function classifyRecordingDuration(
  durationSec: number,
  warnAt: number = RECORDING_WARN_THRESHOLD_SEC,
  capAt: number = RECORDING_MAX_DURATION_SEC
): RecordingDurationState {
  if (durationSec >= capAt) return 'capped';
  if (durationSec >= warnAt) return 'warning';
  return 'ok';
}

/**
 * Seconds remaining until the hard cap kicks in. Floors at 0 so the UI
 * never shows a negative remaining-time.
 */
export function secondsUntilCap(
  durationSec: number,
  capAt: number = RECORDING_MAX_DURATION_SEC
): number {
  return Math.max(0, capAt - durationSec);
}

export type AppStateLike = 'active' | 'background' | 'inactive' | string;

/**
 * Decide whether an AppState transition should auto-stop an in-flight
 * recording. Backgrounding while recording almost always means the user
 * forgot — flush the buffer and transcribe what we have rather than
 * losing the entry entirely.
 *
 * Gates on `next` (not `prev`) — `AppState.currentState` can be `'unknown'`
 * on Android during cold start, and requiring `prev === 'active'` would
 * skip the very first background transition and silently lose the
 * recording. The `isRecording` guard alone is enough to prevent stray
 * fires while idle; the `prev !== next` check suppresses no-op repeats.
 */
export function shouldStopRecordingOnAppState(
  prev: AppStateLike,
  next: AppStateLike,
  isRecording: boolean
): boolean {
  if (!isRecording) return false;
  if (next === prev) return false;
  return next === 'background' || next === 'inactive';
}

/**
 * Narrow an unknown caught value to a user-facing string. Falls back to
 * `fallback` when the value can't be coerced to a meaningful message.
 */
export function normalizeRecordingError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error.length > 0) return error;
  return fallback;
}

export interface WhisperTranscriptionResult {
  result?: string;
  text?: string;
}

/**
 * Strip whisper.cpp's non-speech annotations. It emits bracketed/parenthesized
 * markers for non-speech audio — e.g. "[BLANK_AUDIO]", "[ Silence ]", "(music)"
 * — which should never become journal content. A transcript that is ONLY such
 * markers means nothing was said, so it collapses to an empty string.
 */
export function stripNonSpeechMarkers(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pull the transcription string out of whisper.rn's result shape, which
 * has historically used both `result` and `text` keys depending on the
 * underlying ggml build. Returns the first candidate that has real speech
 * after non-speech markers are stripped — `??` would treat an empty-string
 * `result` as present and drop a valid `text` fallback, and a "[BLANK_AUDIO]"
 * candidate would otherwise be saved as an entry.
 */
export function extractTranscription(
  result: WhisperTranscriptionResult | null | undefined
): string {
  if (!result) return '';
  const candidates = [result.result, result.text];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const cleaned = stripNonSpeechMarkers(c);
      if (cleaned) return cleaned;
    }
  }
  return '';
}
