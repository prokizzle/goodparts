import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { File, FileMode } from 'expo-file-system';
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
  extractTranscription,
  isTransientHttpStatus,
  isRetryableDownloadError,
  hasEnoughDiskForModelDownload,
  isStorageError,
  MODEL_STORAGE_MESSAGE,
  shouldResumeIncompleteDownload,
  looksLikeModelPrefix,
  whisperDownloadBackoffMs,
  type WhisperTranscriptionResult,
} from './recordingUtils';
import { RECORDING_MAX_DURATION_SEC } from './recordingTakeLifecycle';
import { LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE } from './transcriptionRetryPolicy';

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
  /**
   * whisper.rn's native teardown — frees the ~148MB in-memory model. Optional/
   * defensively typed: older whisper.rn builds, and this file's own test mocks,
   * may not expose it.
   */
  release?: () => Promise<void>;
}

let context: WhisperContext | null = null;
let contextInFlight: Promise<WhisperContext> | null = null;
// Tracks a fire-and-forget native teardown (releaseWhisperContext) still in
// flight, so a re-init started right after (e.g. backgrounding immediately
// followed by foregrounding) waits for the OLD native context to actually
// free before initWhisper() starts a new one — two live native whisper.rn
// contexts is not a state the single-flight design was built to survive.
let releaseInFlight: Promise<void> | null = null;
// Bound the wait on a pending native release: it should already resolve fast
// (releaseInFlight's own .catch/.finally clear it on any outcome), but a
// stuck native call must not hang ensureContext() forever — the caller
// waiting on it may be a foreground return the user is staring at.
const RELEASE_WAIT_TIMEOUT_MS = 10_000;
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

// Best-effort: clearing the pause-state file must NEVER abort the caller. It runs on
// the success path (a completed download must not fail because state cleanup did),
// before a fresh download and on the cached-model fast path — a filesystem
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

// The immutable model file itself is the durable checkpoint on both platforms.
// ponytail: one 8 MiB range in memory; use smaller ranges if low-memory devices need it.
const MODEL_RANGE_BYTES = 8 * 1024 * 1024;
const INCOMPLETE_MODEL = 'The voice model download was incomplete. Please try again on Wi-Fi.';
type ModelDownloadAttempt =
  | { ok: true; uri: string }
  | { ok: false; error: unknown; retryable: boolean };

/**
 * Whether the file already at `cached` is plausibly a model prefix rather than whatever else a
 * previous run left there. See looksLikeModelPrefix for why length alone cannot answer this.
 *
 * Reads only the first four bytes, positioned, rather than opening the file: a completed model is
 * ~148 MB and reading it into memory to inspect its header would be its own problem.
 */
async function retainedPrefixIsModel(cached: string, size: number): Promise<boolean> {
  if (!shouldResumeIncompleteDownload(size, WHISPER_MODEL_BYTES)) return false;
  try {
    const head = await FileSystem.readAsStringAsync(cached, {
      encoding: 'base64',
      position: 0,
      length: 4,
    });
    return looksLikeModelPrefix(head);
  } catch {
    // Unreadable is not trustworthy. Falling through to a fresh start costs a re-download;
    // resuming onto it risks a corrupt model that passes every later check.
    return false;
  }
}

async function modelPrefixBytes(cached: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(cached);
  return info.exists ? info.size : 0;
}

function appendModelRange(cached: string, scratch: string): void {
  const file = new File(cached);
  if (!file.exists) file.create();
  const bytes = new File(scratch).bytesSync();
  const handle = file.open(FileMode.Append);
  try {
    handle.writeBytes(bytes);
  } finally {
    handle.close();
  }
}

async function downloadModelRange(cached: string, offset: number): Promise<ModelDownloadAttempt> {
  const scratch = `${cached}.part`;
  const end = Math.min(offset + MODEL_RANGE_BYTES, WHISPER_MODEL_BYTES) - 1;
  const task = FileSystem.createDownloadResumable(WHISPER_MODEL_URL, scratch, {
    headers: { Range: `bytes=${offset}-${end}` },
  }, (progress) => {
    emitDownloadProgress((offset + Math.max(0, progress.totalBytesWritten)) / WHISPER_MODEL_BYTES);
  });
  const result = await task.downloadAsync();
  const status = result?.status;
  if (!result || (status !== 200 && status !== 206)) {
    // A stale prefix rejected by the origin gets one clean restart within the retry budget.
    if (status === 416) await FileSystem.deleteAsync(cached, { idempotent: true });
    return {
      ok: false,
      error: new Error(`The voice model download failed (HTTP ${status ?? 'unknown'}).`),
      retryable: typeof status !== 'number' || isTransientHttpStatus(status),
    };
  }
  const size = await modelPrefixBytes(scratch);
  if (status === 200 && size === WHISPER_MODEL_BYTES) {
    // A server ignoring Range supplied a complete model: replace, never append it.
    //
    // Remove the retained prefix FIRST. The legacy moveAsync has no overwrite option and the
    // native move fails outright when the destination exists (iOS), which is exactly the case
    // here whenever a prefix is being resumed — and the only case this branch can be reached
    // with. attemptModelDownload's finally then deletes the scratch file, so the failure would
    // discard a complete, already-validated body and leave the prefix that caused it: against a
    // Range-ignoring origin the download could never finish, no matter how many retries.
    //
    // Deleting before the move rather than after is what makes this safe to interrupt. The
    // scratch file is the validated full model at this point, so a process death between the
    // two lines leaves no prefix and a complete `.part`; the next attempt starts cleanly from
    // zero. The reverse order could leave a full-length `cached` that was never actually
    // written.
    // Conditional on the destination actually existing, rather than on `offset > 0`: a previous
    // run can leave a zero-length file behind (appendModelRange creates before it writes), which
    // reports a prefix of 0 bytes and would still block the move.
    if ((await FileSystem.getInfoAsync(cached)).exists) {
      await FileSystem.deleteAsync(cached, { idempotent: true });
    }
    await FileSystem.moveAsync({ from: scratch, to: cached });
    return { ok: true, uri: cached };
  }
  // `headers` is typed as required, but this object crosses the native bridge and the same
  // function already distrusts its shape a few lines up (`result?.status`). Being defensive on
  // one field and not the other is the inconsistency worth closing: `Object.entries(undefined)`
  // throws a TypeError, and a TypeError message matches none of the retryable patterns in
  // isRetryableDownloadError, so it would DEAD-END onboarding rather than back off and retry.
  //
  // Defaulting to {} degrades to exactly the right thing instead: `range` is undefined, the
  // mismatch branch below rejects the response as INCOMPLETE_MODEL, and that message IS
  // retryable — so a malformed result costs one clean retry rather than the whole download.
  const range = Object.entries(result.headers ?? {}).find(([key]) => key.toLowerCase() === 'content-range')?.[1];
  if (status !== 206 || range !== `bytes ${offset}-${end}/${WHISPER_MODEL_BYTES}` || size !== end - offset + 1) {
    return { ok: false, error: new Error(INCOMPLETE_MODEL), retryable: true };
  }
  appendModelRange(cached, scratch);
  return { ok: true, uri: cached };
}

async function attemptModelDownload(cached: string): Promise<ModelDownloadAttempt> {
  try {
    let offset = await modelPrefixBytes(cached);
    if (offset > WHISPER_MODEL_BYTES) {
      await FileSystem.deleteAsync(cached, { idempotent: true });
      offset = 0;
    }
    while (offset < WHISPER_MODEL_BYTES) {
      await requireWifiForDownload();
      try {
        const outcome = await downloadModelRange(cached, offset);
        if (!outcome.ok) return outcome;
        const next = await modelPrefixBytes(cached);
        if (next <= offset || next > WHISPER_MODEL_BYTES) throw new Error(INCOMPLETE_MODEL);
        offset = next;
        emitDownloadProgress(offset / WHISPER_MODEL_BYTES);
      } catch (error) {
        return { ok: false, error, retryable: isRetryableDownloadError(error) };
      }
    }
    return { ok: true, uri: cached };
  } finally {
    // Scratch cleanup cannot turn successfully retained bytes into a failed preparation.
    await FileSystem.deleteAsync(`${cached}.part`, { idempotent: true }).catch(() => {});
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
    const cached = modelCachePath();
    const info = await FileSystem.getInfoAsync(cached);
    if (info.exists && info.size === WHISPER_MODEL_BYTES) {
      await clearDownloadPauseState();
      // Sweep a scratch file the previous run could not clean up. attemptModelDownload deletes
      // it in a finally, but a process killed between appending the LAST validated range and
      // reaching that finally leaves the model already at its exact expected size with up to
      // 8 MiB of scratch beside it. Every later launch then takes this branch and returns
      // immediately, so nothing would ever revisit it — the leak is permanent rather than
      // transient, which is what makes it worth a call on the fast path.
      //
      // Best-effort and awaited but never thrown: a cached, complete model must not fail to
      // prepare because a cleanup did.
      await FileSystem.deleteAsync(`${cached}.part`, { idempotent: true }).catch(() => {});
      emitDownloadProgress(1);
      if (onDownloadProgress) {
        notifyDownloadProgressListener(onDownloadProgress, lastDownloadProgress);
      }
      return cached;
    }
    emitDownloadProgress(info.exists && shouldResumeIncompleteDownload(info.size, WHISPER_MODEL_BYTES)
      ? info.size / WHISPER_MODEL_BYTES : 0);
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
    await clearDownloadPauseState();
    await FileSystem.deleteAsync(`${cached}.part`, { idempotent: true });
    // Keep plausible prefixes even when the process died before writing any resume metadata —
    // but "plausible" has to mean more than "non-empty and undersized". The old downloader wrote
    // whatever the response body held, so a run that died before its status check could leave an
    // HTML or JSON error page here. Resuming from its length appends real model bytes after it
    // and reaches EXACTLY the expected size with a corrupt file, which the final size check
    // cannot catch: it surfaces later as an unexplained native init failure.
    //
    // A genuine prefix starts with the ggml magic; an error page does not. A read failure is
    // treated as "not a model" so the safe direction is a fresh start, never resuming onto
    // something unreadable.
    if (info.exists && !(await retainedPrefixIsModel(cached, info.size))) {
      await FileSystem.deleteAsync(cached, { idempotent: true });
    }
    const resumable = (await FileSystem.getInfoAsync(cached)).exists;

    // GOO-501: free-space pre-check BEFORE any bytes move. A device without
    // room for the ~148 MB model previously failed mid-write with ENOSPC and
    // the copy blamed Wi-Fi. A RESUMABLE partial only needs its remaining
    // bytes (its own size is already spent from `freeBytes`); a probe failure
    // fails open (the write still surfaces a real shortage below).
    const freeBytes = await FileSystem.getFreeDiskStorageAsync().catch(() => null);
    // Keyed off `resumable`, not off the stale `info`: a prefix just rejected as not-a-model has
    // been deleted, so its bytes are free again and reserving only the remainder would under-ask.
    const partialBytes =
      resumable && info.exists && shouldResumeIncompleteDownload(info.size, WHISPER_MODEL_BYTES)
        ? info.size
        : 0;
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
    // dead-ends onboarding. Each attempt continues from the retained file length.
    // Invalid response bodies stay in scratch storage and never enter the prefix.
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
      const outcome = await attemptModelDownload(cached);
      if (outcome.ok) {
        await clearDownloadPauseState();
        emitDownloadProgress(1);
        return outcome.uri;
      }
      lastError = outcome.error;
      lastFailureRetryable = outcome.retryable;
      if (!outcome.retryable || attempt >= WHISPER_DOWNLOAD_MAX_ATTEMPTS) break;
      addAppBreadcrumb(
        'whisper.download',
        'Retrying whisper model download after a transient failure',
        {
          attempt,
          maxAttempts: WHISPER_DOWNLOAD_MAX_ATTEMPTS,
          resuming: (await modelPrefixBytes(cached)) > 0,
        },
        'warning'
      );
      await sleep(whisperDownloadBackoffMs(attempt));
    }

    // Every attempt failed. Completed prefixes remain on disk. Capture the REAL error
    // (which may be a raw NSError/network string) to Sentry — tagged with the ACTUAL attempts made, not the max, so an early break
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

/**
 * Let a replacement wait briefly for the old native model to free. A timeout is reported but does
 * not block progress: releaseWhisperContext has already removed the old context from JS state.
 */
async function awaitPendingWhisperRelease(): Promise<void> {
  if (!releaseInFlight) return;
  try {
    await withTimeout(releaseInFlight, RELEASE_WAIT_TIMEOUT_MS, 'Whisper release wait timed out');
  } catch (waitError) {
    // releaseInFlight itself never rejects (its own .catch swallows the
    // native error), so the only way to land here is withTimeout's own
    // timeout rejection — always an Error. Proceed anyway: `context` was
    // already dropped by releaseWhisperContext(), so a new init is the
    // only path forward regardless of whether the OLD native teardown
    // ever actually finishes.
    Sentry.captureException(waitError as Error, {
      tags: { flow: 'ensureContext', operation: 'awaitReleaseInFlight' },
    });
  }
}

/** Complete the native half of preparation; the public wrapper owns shared context state. */
async function initializeWhisperContext(
  onDownloadProgress?: (fraction: number) => void,
): Promise<WhisperContext> {
  await awaitPendingWhisperRelease();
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
  return ctx as WhisperContext;
}

export async function ensureContext(
  onDownloadProgress?: (fraction: number) => void
): Promise<WhisperContext> {
  if (context) return context;
  if (contextInFlight) return contextInFlight;

  contextInFlight = initializeWhisperContext(onDownloadProgress)
    .then((initializedContext) => {
      context = initializedContext;
      return initializedContext;
    })
    .finally(() => {
      contextInFlight = null;
    });

  return contextInFlight;
}

/**
 * True while a native context is being downloaded/initialized, from ANY
 * caller — this hook's own warm-up, onboarding, or Settings all funnel
 * through the same module-level ensureContext()/contextInFlight. A caller
 * deciding whether it is safe to release the context must check this rather
 * than its own local "am I preparing" flag, which only reflects calls IT made.
 */
export function isContextInitializing(): boolean {
  return contextInFlight !== null;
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
  const ctx = context;
  context = null;
  if (!ctx || typeof ctx.release !== 'function') return;
  // Fire-and-forget from the caller's perspective (an app backgrounding must
  // not block on native teardown) — but ensureContext() awaits this via
  // releaseInFlight before starting a new initWhisper(), so a fast
  // background-then-foreground can't run two native contexts at once.
  try {
    const thisRelease: Promise<void> = ctx.release()
      .catch((error: unknown) => {
        Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
          tags: { flow: 'releaseWhisperContext' },
        });
      })
      .finally(() => {
        // Only clear the shared slot if it's still THIS release — a slower
        // earlier release settling after a newer one started must not null
        // out the newer one's still-pending reference out from under it.
        if (releaseInFlight === thisRelease) releaseInFlight = null;
      });
    releaseInFlight = thisRelease;
  } catch (error) {
    // Defensively typed release() — a build whose binding throws synchronously
    // instead of rejecting must not crash the caller (an AppState listener).
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
      tags: { flow: 'releaseWhisperContext', operation: 'syncThrow' },
    });
  }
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
