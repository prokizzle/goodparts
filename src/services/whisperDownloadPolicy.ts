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
 * Whether an HTTP status from a COMPLETED download is transient and worth retrying.
 * `downloadAsync()` resolves (does not reject) on non-2xx and writes the error-page
 * body to disk, so the caller must inspect the status itself. 416 is included
 * because stale resume data is recoverable by dropping it and restarting fresh.
 */
export function isTransientHttpStatus(status: number): boolean {
  if (status === 408 || status === 416 || status === 425 || status === 429) return true;
  return status >= 500 && status <= 599;
}

// Substrings that mark a THROWN download rejection as a transient network fault.
// Matched case-insensitively against the error message. Covers wrapped iOS
// NSError descriptions and Android java.net connection/DNS messages. The
// `connect` STEM also matches "could not connect to" / "cannot connect to host".
const RETRYABLE_DOWNLOAD_ERROR_PATTERNS = [
  'network request failed',
  'connect',
  'econnreset',
  'econnrefused',
  'socket',
  'timeout',
  'timed out',
  'gateway',
  'hostname',
  'resolve host',
  'could not be found',
  'dns',
  'offline',
  // A completed-but-wrong-size body: re-downloading fresh usually clears it.
  'the voice model download was incomplete',
];

/** Whether a thrown download fault should be retried; storage failures are terminal. */
export function isRetryableDownloadError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (!message || isStorageError(error)) return false;
  return RETRYABLE_DOWNLOAD_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

/**
 * Write headroom beyond remaining bytes: temp-file slack, resume bookkeeping,
 * and room so the download doesn't wedge the device at 0 bytes free.
 */
export const WHISPER_DOWNLOAD_HEADROOM_BYTES = 50 * 1024 * 1024;

/**
 * Whether the device has room to download the rest of the model. Resuming needs
 * only remaining bytes plus headroom. A failed free-space probe fails open so it
 * cannot block a download the disk could hold; a real shortage surfaces as ENOSPC.
 */
export function hasEnoughDiskForModelDownload(
  freeBytes: number | null,
  alreadyDownloadedBytes: number,
): boolean {
  if (freeBytes == null) return true;
  const remaining = Math.max(WHISPER_MODEL_BYTES - alreadyDownloadedBytes, 0);
  return freeBytes >= remaining + WHISPER_DOWNLOAD_HEADROOM_BYTES;
}

// Platform disk-full signatures: POSIX ENOSPC, iOS NSFileWriteOutOfSpaceError,
// and the plain-language phrasings OEM download stacks wrap around them.
const STORAGE_ERROR_PATTERNS = [
  'enospc',
  'no space left',
  'out of space',
  'not enough space',
  // Also matches MODEL_STORAGE_MESSAGE if a wrapped rethrow is classified again.
  'not enough free space',
  'disk full',
  'storage full',
  'nsfilewriteoutofspaceerror',
];

/** Whether a thrown download/write error is a disk-space failure. */
export function isStorageError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (!message) return false;
  return STORAGE_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

/**
 * Stable user-facing storage message shared by the downloader and recording
 * affordance so a disk-space failure is not mislabeled as a Wi-Fi problem.
 */
export const MODEL_STORAGE_MESSAGE =
  'Not enough free space for the voice model. Free up about 200 MB and tap the mic to retry.';

/** Keep only a genuine partial download for range resume; empty/oversized files restart. */
export function shouldResumeIncompleteDownload(downloadedBytes: number, expectedBytes: number): boolean {
  return downloadedBytes > 0 && downloadedBytes < expectedBytes;
}

/**
 * First four bytes of a ggml model, base64-encoded: `6c 6d 67 67` ("lmgg", the ggml
 * magic stored little-endian). Verified against the pinned revision with a ranged request.
 */
export const WHISPER_MODEL_MAGIC_BASE64 = 'bG1nZw==';

/**
 * Whether a retained prefix is plausibly the model rather than something else left at that path.
 *
 * Length alone cannot tell them apart. The old downloader wrote whatever response body it got,
 * so a process that died before its status check could leave an HTML or JSON error page at this
 * URI — non-empty and far under the expected size, which looks like a valid resume prefix. The
 * range downloader could append real model bytes to that body, reach exactly the expected size,
 * and pass the final size check; failure would then surface later as an unexplained native init
 * error.
 *
 * Checking magic preserves genuine partial downloads (including orphan prefixes from the old
 * Android downloader) while rejecting error pages. This is deliberately not a whole-file
 * checksum: a partial file's digest is unknown, and a completed-file check is too late to avoid
 * downloading 148 MB onto a bad prefix.
 */
export function looksLikeModelPrefix(firstBytesBase64: string | null): boolean {
  return firstBytesBase64 === WHISPER_MODEL_MAGIC_BASE64;
}

/**
 * Exponential backoff with full jitter for the just-failed 1-indexed attempt.
 * Full jitter de-synchronizes installs recovering from the same origin outage.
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

/** Clamp a fraction to [0,1]. */
export function clampFraction(fraction: number): number {
  return Math.min(Math.max(fraction, 0), 1);
}
