import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { File, FileMode } from 'expo-file-system';
import { addAppBreadcrumb } from './sentry';
import { loadExpoNetwork } from './expoNetwork';
import { isOnline } from './network';
import { modelCachePath, whisperCacheDir } from './recordingPaths';
import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  WHISPER_DOWNLOAD_MAX_ATTEMPTS,
  isTransientHttpStatus,
  isRetryableDownloadError,
  hasEnoughDiskForModelDownload,
  isStorageError,
  MODEL_STORAGE_MESSAGE,
  shouldResumeIncompleteDownload,
  looksLikeModelPrefix,
  whisperDownloadBackoffMs,
} from './whisperDownloadPolicy';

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
    handle.writeBytesSync(bytes);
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

async function completeCachedModelPath(
  cached: string,
  onDownloadProgress?: (fraction: number) => void,
): Promise<string | null> {
  const info = await FileSystem.getInfoAsync(cached);
  if (!info.exists || info.size !== WHISPER_MODEL_BYTES) return null;

  await clearDownloadPauseState();
  // Sweep a scratch file the previous run could not clean up. attemptModelDownload deletes
  // it in a finally, but a process killed between appending the LAST validated range and
  // reaching that finally leaves the model already at its exact expected size with up to
  // 8 MiB of scratch beside it. Every later launch then takes this branch and returns
  // immediately, so nothing would ever revisit it — the leak is permanent rather than
  // transient, which is what makes it worth a call on the fast path. Best-effort and awaited
  // but never thrown: a cached, complete model must not fail to prepare because cleanup did.
  await FileSystem.deleteAsync(`${cached}.part`, { idempotent: true }).catch(() => {});
  emitDownloadProgress(1);
  if (onDownloadProgress) notifyDownloadProgressListener(onDownloadProgress, lastDownloadProgress);
  return cached;
}

async function prepareDownloadDestination(cached: string, info: FileSystem.FileInfo): Promise<boolean> {
  await requireWifiForDownload();
  await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true }).catch(
    async (e) => {
      // Kotlin's mkdirs() swallows ENOSPC and expo throws a message with no storage keyword,
      // so isStorageError cannot see it. Disambiguate with the probe: a failed mkdir on a disk
      // too small for the model gets the storage copy (the gate below would block with it
      // anyway); anything else propagates untouched.
      const free = await FileSystem.getFreeDiskStorageAsync().catch(() => null);
      if (isStorageError(e) || (free != null && !hasEnoughDiskForModelDownload(free, 0))) {
        throw new Error(MODEL_STORAGE_MESSAGE);
      }
      throw e;
    },
  );
  await purgeStaleModels();
  await clearDownloadPauseState();
  await FileSystem.deleteAsync(`${cached}.part`, { idempotent: true });
  // Keep plausible prefixes even when the process died before writing resume metadata — but
  // "plausible" means more than "non-empty and undersized". The old downloader could leave an
  // HTML or JSON error page here; appending real bytes would reach the expected size with a
  // corrupt model. A genuine prefix starts with the ggml magic, and unreadable takes the safe,
  // fresh-download path.
  if (info.exists && !(await retainedPrefixIsModel(cached, info.size))) {
    await FileSystem.deleteAsync(cached, { idempotent: true });
  }
  return (await FileSystem.getInfoAsync(cached)).exists;
}

async function assertDownloadHasDiskSpace(
  info: FileSystem.FileInfo,
  resumable: boolean,
): Promise<void> {
  // GOO-501: check before moving bytes. A retained prefix is already spent, so reserve only
  // the remainder; a probe failure fails open so the write can surface the real shortage.
  // `resumable` prevents a rejected prefix from reducing the reservation.
  const freeBytes = await FileSystem.getFreeDiskStorageAsync().catch(() => null);
  const partialBytes =
    resumable && info.exists && shouldResumeIncompleteDownload(info.size, WHISPER_MODEL_BYTES)
      ? info.size
      : 0;
  if (freeBytes !== null && !hasEnoughDiskForModelDownload(freeBytes, partialBytes)) {
    addAppBreadcrumb(
      'whisper.download',
      'Blocked whisper model download: not enough free disk space',
      { freeBytes, partialBytes },
      'warning',
    );
    throw new Error(MODEL_STORAGE_MESSAGE);
  }
}

async function downloadModelWithRetry(cached: string): Promise<string> {
  // Hugging Face's CDN throws transient 5xx/timeouts under load (GOODPARTS-IOS-12); each
  // bounded retry continues from retained bytes, and invalid bodies stay in scratch storage.
  let lastError: unknown = new Error('The voice model download failed. Please try again on Wi-Fi.');
  let attemptsMade = 0;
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
      'warning',
    );
    await sleep(whisperDownloadBackoffMs(attempt));
  }

  // Keep retained bytes, report the diagnostic, and surface stable card copy rather than a raw
  // native/network string. Exhausted transient failures and terminal failures need different
  // copy, so a 404 or disk-full failure does not tell someone to check their connection.
  const finalError = lastError instanceof Error ? lastError : new Error(String(lastError));
  Sentry.captureException(finalError, {
    tags: { flow: 'downloadResume', attempts: attemptsMade, terminal: !lastFailureRetryable },
  });
  throw new Error(
    isStorageError(finalError)
      ? MODEL_STORAGE_MESSAGE
      : lastFailureRetryable
        ? 'The voice model download keeps failing. Please check your connection and try again.'
        : 'The voice model could not be prepared. Please try again later.',
  );
}

export async function ensureWhisperModelDownloaded(onDownloadProgress?: (fraction: number) => void): Promise<string> {
  // ensureContext owns the single-flight lock for download and native initialization.
  try {
    const cached = modelCachePath();
    const cachedModel = await completeCachedModelPath(cached, onDownloadProgress);
    if (cachedModel) return cachedModel;

    const info = await FileSystem.getInfoAsync(cached);
    emitDownloadProgress(
      info.exists && shouldResumeIncompleteDownload(info.size, WHISPER_MODEL_BYTES)
        ? info.size / WHISPER_MODEL_BYTES
        : 0,
    );
    if (onDownloadProgress) {
      downloadProgressListeners.add(onDownloadProgress);
      notifyDownloadProgressListener(onDownloadProgress, lastDownloadProgress);
    }

    const resumable = await prepareDownloadDestination(cached, info);
    await assertDownloadHasDiskSpace(info, resumable);
    return await downloadModelWithRetry(cached);
  } finally {
    if (onDownloadProgress) downloadProgressListeners.delete(onDownloadProgress);
  }
}
