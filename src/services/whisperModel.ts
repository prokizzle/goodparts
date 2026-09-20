import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
// @ts-expect-error - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';
import { addAppBreadcrumb } from './sentry';
import { withTimeout } from './recordingAsync';
import { loadExpoNetwork } from './expoNetwork';
import { isOnline } from './network';
import { modelCachePath, whisperCacheDir } from './recordingPaths';
import type { Transcriber, TranscribeOptions } from './transcription/types';
import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  WHISPER_DOWNLOAD_MAX_ATTEMPTS,
  RECORDING_MAX_DURATION_SEC,
  extractTranscription,
  isTransientHttpStatus,
  isRetryableDownloadError,
  hasEnoughDiskForModelDownload,
  isStorageError,
  MODEL_STORAGE_MESSAGE,
  shouldResumeIncompleteDownload,
  whisperDownloadBackoffMs,
  type WhisperTranscriptionResult,
} from './recordingUtils';
import { LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE } from './transcriptionRetryPolicy';

type WhisperDownloadPauseState = {
  url: string;
  fileUri: string;
  resumeData?: string;
};

// A whisper.rn context, used for file transcription: transcribe(path) returns a
// handle whose `promise` resolves to the transcript. Typed as
// WhisperTranscriptionResult (result | text) so callers can hand the resolved
// value straight to extractTranscription() without a cast — different ggml
// builds surface the text under either key.
interface WhisperContext {
  transcribe: (
    filePath: string,
    options?: { language?: string },
  ) => {
    promise: Promise<WhisperTranscriptionResult>;
    /**
     * whisper.rn's abort handle for the in-flight transcription. Invoked when the
     * JS-side timeout fires so the NATIVE op is cancelled BEFORE the single-flight
     * drain loop re-enters whisper's one context for the next job — otherwise a
     * timed-out (but still-running) native transcribe would be re-entered, the
     * exact single-context invariant single-flight is meant to protect. Optional/
     * defensively typed: older whisper.rn builds may not expose it.
     */
    stop?: () => void | Promise<void>;
  };
}

let context: WhisperContext | null = null;
let contextInFlight: Promise<WhisperContext> | null = null;
let lastDownloadProgress = 0;
const downloadProgressListeners = new Set<(fraction: number) => void>();

function downloadStatePath(): string {
  return `${whisperCacheDir()}/${WHISPER_DOWNLOAD_STATE}`;
}

// Reclaim disk from a superseded model file (e.g. the old ~488MB ggml-small.en.bin
// left behind after switching to base.en). Best-effort: any failure must never block
// preparing the current model. Removes every ggml-*.bin in the cache dir that isn't
// the current WHISPER_MODEL_FILENAME.
async function purgeStaleModels(): Promise<void> {
  try {
    const dir = whisperCacheDir();
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) return;
    const names = await FileSystem.readDirectoryAsync(dir);
    for (const name of names) {
      if (/^ggml-.*\.bin$/.test(name) && name !== WHISPER_MODEL_FILENAME) {
        await FileSystem.deleteAsync(`${dir}/${name}`, { idempotent: true }).catch(() => {});
      }
    }
  } catch {
    // best-effort cleanup — never block model prep on it
  }
}

export async function isWhisperModelDownloaded(): Promise<boolean> {
  const info = await FileSystem.getInfoAsync(modelCachePath());
  return info.exists && info.size === WHISPER_MODEL_BYTES;
}

function notifyDownloadProgressListener(
  listener: (fraction: number) => void,
  fraction: number
): void {
  try {
    listener(fraction);
  } catch (error) {
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)), { tags: { flow: 'downloadProgress' } });
    if (__DEV__) {
      console.warn('Whisper download progress listener failed.', error);
    }
  }
}

function emitDownloadProgress(fraction: number): void {
  lastDownloadProgress = Math.min(Math.max(fraction, 0), 1);
  downloadProgressListeners.forEach((listener) => {
    notifyDownloadProgressListener(listener, lastDownloadProgress);
  });
}

async function readDownloadResumeData(): Promise<string | undefined> {
  const path = downloadStatePath();
  const info = await FileSystem.getInfoAsync(path);
  if (!info.exists) return undefined;
  try {
    const raw = await FileSystem.readAsStringAsync(path);
    const state = JSON.parse(raw) as WhisperDownloadPauseState;
    if (state.url !== WHISPER_MODEL_URL || state.fileUri !== modelCachePath()) {
      return undefined;
    }
    // Resume data is only usable while the partial file it references still exists.
    // A prior exhausted run may have deleted the partial (error-page body / size
    // mismatch) yet left this state file behind; resuming onto a missing file
    // wedges the download into a self-perpetuating single-attempt failure. Drop the
    // orphaned state so the next attempt restarts fresh. (A valid resume partial is
    // SMALLER than the full model, so only missing/empty disqualifies it here.)
    const partial = await FileSystem.getInfoAsync(state.fileUri);
    if (!partial.exists || partial.size === 0) {
      await clearDownloadPauseState();
      return undefined;
    }
    return state.resumeData;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'readDownloadResumeData' } });
    return undefined;
  }
}

async function writeDownloadPauseState(state: WhisperDownloadPauseState): Promise<void> {
  await FileSystem.writeAsStringAsync(downloadStatePath(), JSON.stringify(state));
}

// Best-effort: clearing the pause-state file must NEVER abort the caller. It runs on
// the success path (a completed download must not fail because state cleanup did),
// per-attempt in the retry loop, and on the cached-model fast path — a filesystem
// error here is reported but swallowed.
async function clearDownloadPauseState(): Promise<void> {
  try {
    const path = downloadStatePath();
    const info = await FileSystem.getInfoAsync(path);
    if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true });
  } catch (fsError) {
    Sentry.captureException(fsError, { tags: { flow: 'downloadPauseStateClear' } });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Result of a single download attempt. `uri` present => success. Otherwise the
// attempt failed: `retryable` says whether the outer loop should back off and
// try again, and `resumeData` carries forward a partial (undefined => the next
// attempt must restart fresh, e.g. after an error-page body or size mismatch).
type ModelDownloadAttempt =
  | { ok: true; uri: string }
  | { ok: false; error: unknown; retryable: boolean; resumeData: string | undefined };

// One download attempt. Inspects the resolved HTTP status (a 5xx/429 RESOLVES
// with an error-page body, GOODPARTS-IOS-12) and the completed-file size, and
// maps a mid-stream rejection to resume data so the next attempt continues the
// partial 148MB file instead of re-downloading it.
async function attemptModelDownload(
  cached: string,
  resumeData: string | undefined,
): Promise<ModelDownloadAttempt> {
  const downloadable = FileSystem.createDownloadResumable(
    WHISPER_MODEL_URL,
    cached,
    {},
    (progress) => {
      if (progress.totalBytesExpectedToWrite <= 0) return;
      emitDownloadProgress(
        progress.totalBytesWritten / progress.totalBytesExpectedToWrite
      );
    },
    resumeData
  );

  try {
    const result = await downloadable.downloadAsync();
    if (!result?.uri) throw new Error('Whisper model download returned no URI');

    // HTTP status gate. downloadAsync() resolves (does not reject) on ANY non-2xx
    // and writes the response BODY to disk. Accept only a real 2xx (200, or 206 when
    // a resume returns partial content); treat everything else — 3xx redirect pages,
    // 4xx, 5xx, or a missing status — as a failed attempt. Discard the body and drop
    // resumeData so the retry starts fresh rather than resuming onto a wrong body.
    // Only isTransientHttpStatus (5xx/408/425/429) is worth retrying; a 3xx/4xx is
    // terminal, so it surfaces immediately instead of burning the retry budget. A
    // MISSING/non-numeric status is an ambiguous native hiccup, not a definitive
    // rejection — retry it (bounded) rather than dead-end onboarding on unknown state.
    const status = result.status;
    const hasNumericStatus = typeof status === 'number';
    if (!hasNumericStatus || status < 200 || status >= 300) {
      await FileSystem.deleteAsync(cached, { idempotent: true });
      return {
        ok: false,
        error: new Error(
          `The voice model download failed (HTTP ${hasNumericStatus ? status : 'unknown'}).`
        ),
        retryable: !hasNumericStatus || isTransientHttpStatus(status),
        resumeData: undefined,
      };
    }

    // Integrity gate on a COMPLETED 2xx download. A truncated / throttled body can
    // finish with the wrong size; initWhisper on it throws the opaque "Failed to
    // load the model" (GOODPARTS-IOS-W). Preserve a non-empty prefix as resume
    // data instead of repeatedly downloading the same prefix from zero (GOO-474).
    const finalInfo = await FileSystem.getInfoAsync(result.uri);
    if (!finalInfo.exists || finalInfo.size !== WHISPER_MODEL_BYTES) {
      let nextResume: string | undefined;
      if (
        finalInfo.exists
        && shouldResumeIncompleteDownload(finalInfo.size, WHISPER_MODEL_BYTES)
      ) {
        try {
          nextResume = (await downloadable.pauseAsync()).resumeData;
        } catch {
          // The completed native task cannot provide resume data on this platform.
        }
      }
      if (!nextResume) {
        await FileSystem.deleteAsync(result.uri, { idempotent: true });
      }
      return {
        ok: false,
        error: new Error('The voice model download was incomplete. Please try again on Wi-Fi.'),
        retryable: true,
        resumeData: nextResume,
      };
    }

    return { ok: true, uri: result.uri };
  } catch (e) {
    // A mid-stream network fault. Pause to capture resumeData so the next attempt
    // RESUMES the partial file; pause can fail once the native task has ended, in
    // which case the next attempt simply restarts.
    let nextResume: string | undefined;
    try {
      const paused = await downloadable.pauseAsync();
      nextResume = paused?.resumeData ?? undefined;
    } catch {
      // native task already ended — no resume data available
    }
    return { ok: false, error: e, retryable: isRetryableDownloadError(e), resumeData: nextResume };
  }
}

// Keep the persisted resume state in lock-step with the current in-memory resume
// data. Called after EVERY attempt (not just on exhaustion) so a background/kill
// between retries can resume the partial 148MB file on the next launch instead of
// restarting. A falsy resumeData means the partial was deleted (error-page body /
// size mismatch), so clear any stale state to avoid resuming onto a missing file.
async function persistDownloadResumeState(
  cached: string,
  resumeData: string | undefined
): Promise<void> {
  if (resumeData) {
    try {
      await writeDownloadPauseState({ url: WHISPER_MODEL_URL, fileUri: cached, resumeData });
    } catch (fsError) {
      Sentry.captureException(fsError, { tags: { flow: 'downloadResumeStateWrite' } });
    }
  } else {
    await clearDownloadPauseState();
  }
}

async function requireWifiForDownload(): Promise<void> {
  const network = await loadExpoNetwork()?.getNetworkStateAsync().catch(() => null);
  if (network?.type !== 'WIFI' || !isOnline(network)) {
    throw new Error('Connect to Wi-Fi to download the 148 MB voice model. Once downloaded, it works offline.');
  }
}

async function ensureModelDownloaded(
  onDownloadProgress?: (fraction: number) => void
): Promise<string> {
  // ensureContext owns the single-flight lock for download and native initialization.
  try {
    emitDownloadProgress(0);

    const cached = modelCachePath();
    const info = await FileSystem.getInfoAsync(cached);
    if (info.exists && info.size === WHISPER_MODEL_BYTES) {
      await clearDownloadPauseState();
      emitDownloadProgress(1);
      if (onDownloadProgress) {
        notifyDownloadProgressListener(onDownloadProgress, lastDownloadProgress);
      }
      return cached;
    }
    if (onDownloadProgress) {
      downloadProgressListeners.add(onDownloadProgress);
      notifyDownloadProgressListener(onDownloadProgress, lastDownloadProgress);
    }

    await requireWifiForDownload();
    await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true }).catch(
      async (e) => {
        // Kotlin's mkdirs() swallows ENOSPC and expo throws a message with no
        // storage keyword, so isStorageError can't see it. Disambiguate with
        // the probe: a failed mkdir on a disk too small for the model gets the
        // storage copy (the gate below would block with it anyway); anything
        // else propagates untouched.
        const free = await FileSystem.getFreeDiskStorageAsync().catch(() => null);
        if (isStorageError(e) || (free != null && !hasEnoughDiskForModelDownload(free, 0))) {
          throw new Error(MODEL_STORAGE_MESSAGE);
        }
        throw e;
      }
    );
    await purgeStaleModels();
    let resumeData = await readDownloadResumeData();
    // Delete a non-resumable orphan BEFORE probing free space, so its bytes
    // count as reclaimed. Probing first wedged the device that crashed at 90%
    // of a first download: the ~133 MB orphan depleted `freeBytes`, counted as
    // 0 downloaded, and every retry threw the storage message while the app
    // itself held the space (caught in the GOO-501 adversarial review).
    if (info.exists && info.size !== WHISPER_MODEL_BYTES && !resumeData) {
      await FileSystem.deleteAsync(cached, { idempotent: true });
    }

    // GOO-501: free-space pre-check BEFORE any bytes move. A device without
    // room for the ~148 MB model previously failed mid-write with ENOSPC and
    // the copy blamed Wi-Fi. A RESUMABLE partial only needs its remaining
    // bytes (its own size is already spent from `freeBytes`); a probe failure
    // fails open (the write still surfaces a real shortage below).
    const freeBytes = await FileSystem.getFreeDiskStorageAsync().catch(() => null);
    const partialBytes =
      info.exists && info.size !== WHISPER_MODEL_BYTES && resumeData ? (info.size ?? 0) : 0;
    if (freeBytes !== null && !hasEnoughDiskForModelDownload(freeBytes, partialBytes)) {
      addAppBreadcrumb(
        'whisper.download',
        'Blocked whisper model download: not enough free disk space',
        { freeBytes, partialBytes },
        'warning'
      );
      throw new Error(MODEL_STORAGE_MESSAGE);
    }

    // Bounded retry with exponential backoff + jitter. Hugging Face's CDN throws
    // transient 5xx/timeouts under load (GOODPARTS-IOS-12); a single attempt then
    // dead-ends onboarding. Each attempt resumes the partial file when it can, or
    // restarts fresh after an error-page body / size mismatch.
    let lastError: unknown = new Error(
      'The voice model download failed. Please try again on Wi-Fi.'
    );
    let attemptsMade = 0;
    // Whether the LAST failure was transient (loop exhausted its retries) vs
    // terminal (broke early on a non-retryable error). Drives which user-facing
    // message we surface — a 404 / disk-full shouldn't tell the user to check
    // their connection.
    let lastFailureRetryable = false;
    for (let attempt = 1; attempt <= WHISPER_DOWNLOAD_MAX_ATTEMPTS; attempt++) {
      if (attempt > 1) await requireWifiForDownload();
      attemptsMade = attempt;
      const outcome = await attemptModelDownload(cached, resumeData);
      if (outcome.ok) {
        await clearDownloadPauseState();
        emitDownloadProgress(1);
        return outcome.uri;
      }
      lastError = outcome.error;
      lastFailureRetryable = outcome.retryable;
      resumeData = outcome.resumeData;
      // Persist (or clear) the resume state after EACH attempt so a background/kill
      // between retries resumes the partial file next launch instead of restarting.
      await persistDownloadResumeState(cached, resumeData);
      if (!outcome.retryable || attempt >= WHISPER_DOWNLOAD_MAX_ATTEMPTS) break;
      addAppBreadcrumb(
        'whisper.download',
        'Retrying whisper model download after a transient failure',
        {
          attempt,
          maxAttempts: WHISPER_DOWNLOAD_MAX_ATTEMPTS,
          resuming: resumeData != null,
        },
        'warning'
      );
      await sleep(whisperDownloadBackoffMs(attempt));
    }

    // Every attempt failed. Resume state is already persisted/cleared per-attempt
    // above. Capture the REAL error (which may be a raw NSError/network string) to
    // Sentry — tagged with the ACTUAL attempts made, not the max, so an early break
    // on a fatal error is visible — but throw a STABLE user-facing message. The
    // recording/transcription flow feeds a thrown error's `.message` straight into
    // card copy via normalizeRecordingError, so surfacing "Network request failed"
    // verbatim would leak a technical string; this keeps the diagnostic in Sentry.
    // Distinguish an exhausted TRANSIENT outage (retry-worthy → suggest connection)
    // from a TERMINAL failure (404 / disk-full → don't blame the network) so the
    // copy stays honest and terminal errors aren't masked as connection blips.
    const finalError =
      lastError instanceof Error ? lastError : new Error(String(lastError));
    Sentry.captureException(finalError, {
      tags: {
        flow: 'downloadResume',
        attempts: attemptsMade,
        terminal: !lastFailureRetryable,
      },
    });
    // GOO-501: a disk-full failure gets the storage message — "try again
    // later" (let alone Wi-Fi copy upstream) points the user at the wrong fix.
    throw new Error(
      isStorageError(finalError)
        ? MODEL_STORAGE_MESSAGE
        : lastFailureRetryable
          ? 'The voice model download keeps failing. Please check your connection and try again.'
          : 'The voice model could not be prepared. Please try again later.'
    );
  } finally {
    if (onDownloadProgress) downloadProgressListeners.delete(onDownloadProgress);
  }
}

export async function ensureContext(
  onDownloadProgress?: (fraction: number) => void
): Promise<WhisperContext> {
  if (context) return context;
  if (contextInFlight) return contextInFlight;

  contextInFlight = (async () => {
    try {
      const filePath = await ensureModelDownloaded(onDownloadProgress);
      // Size validation above owns corrupt-file cleanup. Native init errors are
      // opaque (including memory pressure), not evidence that validated bytes are bad.
      let ctx: unknown;
      for (let attempt = 1; ; attempt++) {
        try {
          ctx = await initWhisper({ filePath });
          break;
        } catch (initError) {
          if (attempt >= 2) throw initError;
        }
      }
      if (
        !ctx ||
        typeof ctx !== 'object' ||
        typeof (ctx as { transcribe?: unknown }).transcribe !== 'function'
      ) {
        // Log the technical detail to Sentry, surface a friendly message
        // to the user — `normalizeRecordingError` uses Error.message
        // verbatim, so the throw text becomes UI copy.
        Sentry.captureMessage('initWhisper returned an object without transcribe()', {
          tags: { flow: 'ensureContext' },
          level: 'error',
        });
        throw new Error('Could not start transcription. Please try again.');
      }
      context = ctx as WhisperContext;
      return context;
    } finally {
      contextInFlight = null;
    }
  })();

  return contextInFlight;
}

// Bound the background transcribe so a wedged native call can't latch the
// single-flight worker forever (which would freeze every later job's pending
// card). Generous — 2x the max recording length — so a legitimately slow
// on-device pass over a long take isn't killed prematurely.
const TRANSCRIBE_TIMEOUT_MS = RECORDING_MAX_DURATION_SEC * 2 * 1000;
// Bound the abort handshake after a transcribe timeout: a wedged native stop()
// must not re-latch the worker. Best-effort — once this elapses we proceed, but
// stop() has already signalled the native cancel, so re-entrancy is neutralized.
const TRANSCRIBE_STOP_TIMEOUT_MS = 10_000;

/**
 * Run one background transcription with a hard timeout, cancelling the NATIVE op
 * on timeout. whisper.rn's `transcribe` returns an abort handle ({ promise, stop
 * }); on timeout `withTimeout` rejects the JS promise but the native pass keeps
 * running, so we call `handle.stop()` to cancel it BEFORE the single-flight drain
 * loop re-enters whisper's one context for the next job. Without this, a timed-out
 * (still-running) native transcribe would be re-entered — native re-entrancy on
 * the single context, the exact invariant single-flight protects.
 *
 * `stop()` is bounded + best-effort (a wedged abort must not re-latch the worker)
 * and also fired on a native transcribe error — harmless when the op already
 * finished, and it guarantees the context is signalled free on every exit path.
 */
// Whisper transcription leaf. Body moved verbatim from the former inline
// transcribe path (ensureContext -> ctx.transcribe -> extractTranscription);
// only the signature (wavUri/opts, matching the Transcriber port) and the
// hardcoded 'en' -> opts.language changed.
async function transcribeWithWhisper(
  wavUri: string,
  opts: TranscribeOptions,
): Promise<string> {
  const ctx = await ensureContext();
  const handle = ctx.transcribe(wavUri, { language: opts.language });
  let res: WhisperTranscriptionResult;
  try {
    res = await withTimeout(handle.promise, TRANSCRIBE_TIMEOUT_MS, LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE);
  } catch (e) {
    if (typeof handle.stop === 'function') {
      try {
        await withTimeout(
          Promise.resolve(handle.stop()),
          TRANSCRIBE_STOP_TIMEOUT_MS,
          'Transcription stop timed out',
        );
      } catch (stopErr) {
        Sentry.captureException(stopErr, { tags: { flow: 'transcribeStop' } });
      }
    }
    throw e;
  }
  return extractTranscription(res);
}

export function releaseWhisperContext(): void {
  context = null;
}

export function createWhisperTranscriber(): Transcriber {
  return {
    id: 'whisperOnDevice',
    isReady: isWhisperModelDownloaded,
    prepare: async (onProgress) => {
      await ensureContext(onProgress);
    },
    transcribe: transcribeWithWhisper,
    release: releaseWhisperContext,
  };
}
