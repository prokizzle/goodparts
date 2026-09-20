import { pcm16Level, type RecordingLevel } from './recordingLevel';
import { hasCloudConsentForTake, onCloudConsentGranted } from './transcriptionPreference';
import { AudioModule, setAudioModeAsync } from 'expo-audio';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
import {
  abandonRecordingFocus,
  requestRecordingFocus,
  subscribeAudioFocusChange,
} from './audioFocus';
import type { AutoStopReason } from './recordingFlowMessages';
// SDK 56 split expo-file-system into a new File/Directory/Paths API + a
// legacy subpath. The download-with-progress helper we need lives in the
// legacy module; switch to the new API in a follow-up refactor.
import * as FileSystem from 'expo-file-system/legacy';
// @ts-expect-error - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';
// @ts-ignore - @fugood/react-native-audio-pcm-stream ships types under a different module name.
import LiveAudioStream from '@fugood/react-native-audio-pcm-stream';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { base64ToBytes, wavFileChunks } from './wav';
// The NEW expo-file-system API, alongside the legacy import above: FileHandle's
// synchronous writeBytes passes Uint8Arrays over JSI by reference, which is what
// lets the stop path write a 30-minute WAV without ever materialising it as one
// buffer or as base64 (GOO-492). Migrating the legacy download helpers is separate.
import { File, FileMode } from 'expo-file-system';
import {
  initialQueueState,
  enqueue,
  startNext,
  complete,
  discardJobArtifacts,
  discardRestoredCardMessage,
  isQueued,
  planRetry,
  revertJobPatch,
  fail as failJob,
  defer as deferJob,
  hydrate,
  withCurrentWavPaths,
  planOrphanWavDeletions,
  planStartupPersistedRewrite,
  queueAfterPersistAdd,
  resolvedPendingTakeCount,
  storageObjectKey,
  subjectForJob,
  isAlreadySubmitted,
  isDrainableBy,
  jobOwnershipAction,
  adoptOwnerlessJobs,
  liveConsentWaitingIds,
  park as parkJob,
  patchJobInSnapshots,
  pruneConsentWaiting,
  restampMergedJobs,
  restampMergedSnapshots,
  resumeCandidates,
  resumeCardCandidates,
  type DiscardOutcome,
  type RetryOutcome,
  type JobOwnershipAction,
  type QueueState,
  type TranscriptionJob,
} from './transcriptionQueue';
import {
  MERGED_TAKE_OWNERS_KEY,
  ownerAfterMerge,
  parseMergedTakeOwners,
  serializeMergedTakeOwners,
  unionMergedTakeOwners,
  withMergedTakeOwner,
  type MergedTakeOwner,
} from './mergedTakeOwners';

import {
  classifyTranscriptionFailure,
  LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE,
  retryDelayMs,
  shouldRetryTranscription,
} from './transcriptionRetryPolicy';

import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  WHISPER_DOWNLOAD_MAX_ATTEMPTS,
  RECORDING_MAX_DURATION_SEC,
  classifyRecordingDuration,
  PCM_SAMPLE_RATE,
  PCM_INIT_FAILED_MESSAGE,
  pcmCaptureTuning,
  appStateAutoStopAction,
  appStateAutoStopGraceMs,
  audioFocusStopAction,
  normalizeRecordingError,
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
import type { Transcriber, TranscribeOptions } from './transcription/types';
import { transcriptionSentryContext } from './transcription/transcribeDiagnostics';
import { activeTranscriberId } from './transcription/registry';
import {
  cloudAssemblyAITranscriber,
  TranscribeOwnershipMismatchError,
} from './transcription/cloudAssemblyAI';
import { shouldQueueForLater } from './transcriptionOfflineState';
import { isOnline } from './network';
import { shouldUseAsyncTranscription } from './transcription/asyncTranscriptionState';
// A save gated by the server trial/quota (submit_entry P0001) is an EXPECTED
// rejection, not a bug: it must not spam Sentry, and its card copy is
// save-specific (the take transcribed fine) rather than "couldn't transcribe".
import { isExpectedGateRejection } from '../data/trial';
import { isSessionMismatch } from '../supabase/expectedCaller';
import {
  TRANSCRIPTION_HANDLER_UNCONFIGURED,
  shouldDiscardUploadedAudio,
} from './audioCleanupPolicy';
// `supabase/journal.ts` IS a new module-graph edge: cloudAssemblyAI.ts only
// imports `requireSupabaseSession` from `supabase/config.ts` and never touches
// `supabase/journal.ts`, so recording.ts is the only importer of it under
// src/services/. That's fine: `supabase/journal.ts` is a data-access module
// (RPC/Storage wrappers), not the Zustand store, so it doesn't violate the
// store-free rule below — recording.ts still never imports the store directly
// (see TranscriptionCallbacks below for how the store IS reached: the callback
// wiring registered via configureTranscription). Auth is not imported here at
// all any more: both wrappers resolve the session themselves.
import { createEntryAudioUploadUrl, deleteEntryAudio } from '../supabase/journal';

// Transcription model: stream raw PCM from the mic into an in-memory buffer while
// recording, then on stop write a single 16 kHz mono WAV and transcribe the WHOLE
// file once. This is whisper.rn's file `transcribe()` path — accurate over the
// full take (no slice-boundary drops, no VAD early-cutoff) and no live preview.
// (Realtime streaming cut recordings short + missed audio; see the design doc.)
// PCM_SAMPLE_RATE lives in recordingUtils so the per-OS buffer tuning can be
// derived from it under test.
// Base name for the per-recording temp WAV. The transcription jobId is appended
// (`recording-<jobId>.wav`) so each queued take owns a distinct on-disk file:
// the scoping key is the monotonic jobId (decoupled from recordingGeneration),
// which also keys the queue's activeId, the pending card, and the persistence
// record. Exactly one WAV is materialized at a time, bounding memory.
const RECORDING_WAV_PREFIX = 'recording';
// Android AudioSource.VOICE_RECOGNITION: a capture profile tuned for speech
// recognition (skips the telephony AGC / noise suppression that muddies whisper
// input). Ignored on iOS, which has no equivalent AudioSource selector.
const ANDROID_AUDIO_SOURCE_VOICE_RECOGNITION = 6;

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
let downloadInFlight: Promise<string> | null = null;
let lastDownloadProgress = 0;
const downloadProgressListeners = new Set<(fraction: number) => void>();

function whisperCacheDir(): string {
  const base = FileSystem.documentDirectory;
  if (!base) throw new Error('Document directory unavailable');
  return `${base}whisper`;
}

function modelCachePath(): string {
  return `${whisperCacheDir()}/${WHISPER_MODEL_FILENAME}`;
}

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

async function ensureModelDownloaded(
  onDownloadProgress?: (fraction: number) => void
): Promise<string> {
  if (downloadInFlight) {
    if (onDownloadProgress) {
      downloadProgressListeners.add(onDownloadProgress);
      notifyDownloadProgressListener(onDownloadProgress, lastDownloadProgress);
    }

    try {
      return await downloadInFlight;
    } finally {
      if (onDownloadProgress) downloadProgressListeners.delete(onDownloadProgress);
    }
  }

  downloadInFlight = (async () => {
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
      if (!hasEnoughDiskForModelDownload(freeBytes, partialBytes)) {
        addAppBreadcrumb(
          'whisper.download',
          'Blocked whisper model download: not enough free disk space',
          { freeBytes: freeBytes ?? -1, partialBytes },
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
      downloadInFlight = null;
    }
  })();

  try {
    return await downloadInFlight;
  } finally {
    if (onDownloadProgress) downloadProgressListeners.delete(onDownloadProgress);
  }
}

async function ensureContext(
  onDownloadProgress?: (fraction: number) => void
): Promise<WhisperContext> {
  if (context) return context;
  if (contextInFlight) return contextInFlight;

  contextInFlight = (async () => {
    try {
      const filePath = await ensureModelDownloaded(onDownloadProgress);
      // whisper.rn 0.6's initWhisper takes { filePath } (there is no `model` key). A
      // load failure here ("Failed to load the model") almost always means the on-disk
      // file is unusable, so purge it — the next attempt re-downloads fresh instead of
      // re-loading the same bad bytes and trapping the user on an endless Retry.
      let ctx: unknown;
      try {
        ctx = await initWhisper({ filePath });
      } catch (initError) {
        await FileSystem.deleteAsync(modelCachePath(), { idempotent: true }).catch(() => {});
        throw initError;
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

/**
 * Warms the whisper model — kicks off the one-time download + init. Safe
 * to call from a splash / onboarding screen so the model is ready before
 * the user's first recording. No-op if already initialized.
 */
export async function prefetchWhisperModel(
  onDownloadProgress?: (fraction: number) => void
): Promise<void> {
  await getActiveTranscriber().prepare(onDownloadProgress);
}

export interface RecordingState {
  /** Transient mic feedback; never persisted with the take. */
  audioLevel: RecordingLevel;
  isRecording: boolean;
  isTranscribing: boolean;
  duration: number;
  transcription: string;
  /** Retained for the state shape; always '' — transcription happens on stop, not live. */
  partialTranscript: string;
  error: string | null;
}

export interface RecordingResult {
  transcription: string;
  duration: number;
}

// ---------------------------------------------------------------------------
// Background transcription queue
//
// Transcription is decoupled from the live recording session. On stop the WAV is
// written to a jobId-scoped file and a TranscriptionJob is enqueued; a
// single-flight worker (`drainTranscriptions`) transcribes each job serially on
// whisper's one context. recording.ts stays store-free — the store learns about
// pending/transcribed/failed jobs ONLY through the module-level callbacks below,
// registered once via `configureTranscription`.
// ---------------------------------------------------------------------------

/**
 * Module-level callbacks the transcription worker uses to talk to the store,
 * keeping recording.ts free of store imports. Registered ONCE via
 * {@link configureTranscription} (not per-recording): a job can finish after a
 * newer recording has started, so these OUTLIVE any single live session —
 * unlike `onStateChange`, which stays per-call.
 */
export interface TranscriptionCallbacks {
  /**
   * Fired synchronously in the stop path right after the WAV is written +
   * enqueued (and again on Retry / startup rehydrate). `createdAt` is passed so
   * the pending card shares the job's wall-clock stamp — required for stable
   * feed ordering and kill-safe rehydrate.
   */
  onPending: (
    jobId: string,
    durationSec: number,
    promptId: string | null,
    createdAt: number,
    status?: 'transcribing' | 'consent',
  ) => void;
  /**
   * Fired when a job transcribes to non-empty text. RETURNS A PROMISE: the
   * wiring awaits `saveEntry(...)` then resolves the pending card. It RESOLVES on
   * a successful save and REJECTS if the save throws — the worker routes the
   * rejection to {@link onFailed}.
   */
  onTranscribed: (
    text: string,
    durationSec: number,
    promptId: string | null,
    jobId: string,
    /**
     * Idempotency key for submit_entry, derived from the persisted job so it is
     * IDENTICAL across a retry of the same take. Supplied here rather than rebuilt
     * downstream because only this module holds the job; `jobId` alone is not enough
     * (it is a per-session counter that resets on relaunch — see storageObjectKey).
     */
    clientKey: string,
    /** What the take was a reflection on, or null for a free take / prompt answer.
     *  Carried on the job, so a reflection still attributes correctly when the drain
     *  runs after the modal closed or in a later session (GOO-375). */
    subject: ReflectSubjectRef | null,
    /**
     * The account that RECORDED this take — the uid stamped on the job at creation. The save
     * must name this account to the server, not whichever session is live when the drain gets
     * here: a take can finish transcribing after a switch, and naming the live account would
     * make the server accept the previous account's transcript into the new one (GOO-557).
     */
    ownerUid: string | null,
  ) => Promise<void>;
  /** Fired on transcribe error, timeout, empty/no-speech, OR save failure. */
  onFailed: (jobId: string, error: string) => void;
  /** Fired when a cloud upload can't proceed because the device is offline — the
   *  take is queued (not failed) and auto-retries on reconnect. */
  onOffline: (jobId: string) => void;
  /**
   * Fired for a long cloud take INSTEAD OF {@link onTranscribed}: there is no
   * local transcript to hand over. `storagePath` is the just-uploaded WAV's
   * object path in the `entry-audio` bucket (from `createEntryAudioUploadUrl`
   * + the direct-to-Storage upload below). RETURNS A PROMISE: the wiring
   * admits an audio-first entry via `submit_audio_entry`,
   * then resolves the pending card — the entry's pipeline card takes over from
   * here. The store action deliberately does NOT open a Realtime subscription
   * of its own (it has no lifecycle to unsubscribe on, so the channel would
   * leak); live tracking is owned by `usePipelineJobs`'s ref-counted
   * acquire/release, which picks the row up from its 'transcribing' status like
   * any other running entry. Mirrors onTranscribed's save-then-resolve shape.
   * REJECTS on an RPC failure, routed to {@link onFailed} by the worker (WAV +
   * persisted job retained for Retry; the uploaded Storage object is cleaned up
   * — see discardUploadedAudio).
   */
  onAudioUploaded: (
    storagePath: string,
    durationSec: number,
    promptId: string | null,
    jobId: string,
    /** See onTranscribed's `subject` — a long reflection goes up as audio, so the
     *  attribution must not depend on how long the user spoke (GOO-375). */
    subject: ReflectSubjectRef | null,
    /** See onTranscribed's `ownerUid`. */
    ownerUid: string | null,
  ) => Promise<void>;
  /** Fired when a persisted job already has `submittedEntryId` — finish handoff
   *  without re-transcribing or re-submitting. Must load the entry before it
   *  resolves the pending card; see completeSubmittedJob. */
  onAlreadySubmitted: (jobId: string) => Promise<void>;
  /**
   * The uid of the CURRENT session, read at call time rather than captured, because the
   * worker outlives any single session — a take can finish draining after a sign-out.
   * Jobs are stamped with their recording session's uid and only drained for a matching
   * one, so a prior user's audio can never be admitted into a later account.
   */
  currentUid: () => string | null;
}

// AsyncStorage key for the durable transcription queue — the set of every
// enqueued job not yet successfully saved or explicitly discarded. Value is
// JSON.stringify(TranscriptionJob[]); no separate persistence DTO.
const TRANSCRIPTION_QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
// Bound the background transcribe so a wedged native call can't latch the
// single-flight worker forever (which would freeze every later job's pending
// card). Generous — 2x the max recording length — so a legitimately slow
// on-device pass over a long take isn't killed prematurely.
const TRANSCRIBE_TIMEOUT_MS = RECORDING_MAX_DURATION_SEC * 2 * 1000;
// The SAVE leg is bounded inside the store's addEntry (it wraps the irreversible
// submit and treats the post-submit reload as best-effort), so the worker no
// longer wraps notifyTranscribed in its own timeout — doing so would turn a slow
// post-submit reload into a false failure and a duplicate entry on retry.
// Bound the abort handshake after a transcribe timeout: a wedged native stop()
// must not re-latch the worker. Best-effort — once this elapses we proceed, but
// stop() has already signalled the native cancel, so re-entrancy is neutralized.
const TRANSCRIBE_STOP_TIMEOUT_MS = 10_000;
// Bound the Storage upload for a long (async-path) cloud take. This leg runs
// inside the SAME single-flight lock as whisper transcription: an unbounded
// upload would wedge every later queued job — including unrelated short
// on-device takes — until the OS/network eventually gives up on its own. The
// WAV is raw 16 kHz mono PCM (~32 KB/s), so the async path (jobs at/above
// ASYNC_TRANSCRIPTION_THRESHOLD_SEC = 180s) uploads ~5.76 MB at minimum, up to
// ~57 MB for a full RECORDING_MAX_DURATION_SEC (30 min) take. 10 minutes is
// generous for that range — even a slow mobile connection sustaining as little
// as ~100 KB/s finishes the largest take in well under 10 minutes — while still
// eventually freeing a genuinely stalled upload back to the failure path
// (WAV + persisted job retained for Retry) instead of hanging forever.
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
// Bound the orphan-audio cleanup delete (see discardUploadedAudio). It runs on
// an already-failing path inside the single-flight lock, so it gets a short
// leash: the job is going to the failure path either way, and a wedged delete
// must not hold up every later queued job just to tidy one object. Short enough
// to be invisible, long enough for a single Storage DELETE on a slow link.
const AUDIO_CLEANUP_TIMEOUT_MS = 15_000;
// User-facing copy for an empty transcript (whisper returned only non-speech
// markers, or nothing was said). Reused by the stop path and the worker.
const NO_SPEECH_MESSAGE = "Didn't catch any speech. Please try again.";
// Failed-card copy when the SAVE (not the transcribe) was gated by the server
// trial/quota. The take is safely on disk — the user subscribes, then taps Retry.
const SAVE_GATE_MESSAGE =
  "You're out of free entries. Subscribe, then tap Retry to save this one.";

// Runtime FIFO + single-flight state (pure math lives in transcriptionQueue.ts).
let queueState: QueueState = initialQueueState();
// In-memory mirror of the persisted durable set (AsyncStorage). Kept in sync so
// enqueue/complete/discard rewrite the whole array without a read-modify-write
// race. Diverges from queueState after a fail (runtime drops it; persisted keeps
// it) — persisted is the durable superset that survives a relaunch.
let persistedJobs: TranscriptionJob[] = [];
// Monotonic jobId source — deterministic, no Date.now()/random. Seeded past every
// surviving jobId at startup so a re-enqueued survivor never collides with a new
// recording (see runStartupSweep).
let transcriptionSeq = 0;
// Single-flight guard for the worker: whisper's one context is never re-entered.
let transcribeInFlight = false;
// The store-facing callbacks, or null until configureTranscription runs.
let transcriptionCallbacks: TranscriptionCallbacks | null = null;
// Memoizes the one-time startup sweep (queue rehydrate + orphan-WAV cleanup).
let startupPromise: Promise<void> | null = null;
// Discards in flight, by jobId, each with the outcome it settles to. The per-job gate between
// Retry, Discard and the worker: Retry and the session resume do not re-enqueue a take held here,
// and the worker lets go of one before its next irreversible step. Replaced rather than mutated.
let discardsInFlight: ReadonlyMap<string, Promise<DiscardOutcome>> = new Map();
/**
 * Proven merges, newest first: which anonymous account's queued takes a redeemed merge claim moved
 * into which permanent account (GOO-526). Loaded by the startup sweep, added by adoptMergedTakes, and
 * kept in AsyncStorage under its own key. Used to re-stamp takes, to stamp a take stopped after its
 * merge, and to decide whose card a take's is; never as the owner a submit names, which is always
 * the job's own `uid`. Replaced rather than mutated.
 */
let mergedOwners: readonly MergedTakeOwner[] = [];
/** Serializes the merged-owner list's read-merge-write; see persistMergedOwners. */
let mergedOwnersChain: Promise<boolean> = Promise.resolve(true);
/**
 * Takes the drain parked because their owner held no consent for the current cloud disclosure
 * (GOO-654), by jobId. Re-queued by the next consent write; a relaunch or session resume re-checks
 * them anyway. Replaced rather than mutated.
 */
let consentWaiting: ReadonlySet<string> = new Set();
/** Unsubscribes the consent-grant listener; set once, by the first configureTranscription. */
let stopConsentListener: (() => void) | null = null;

/** Stringified monotonic counter: "1", "2", "3", … (deterministic id source). */
function nextJobId(): string {
  return String(++transcriptionSeq);
}

/** Absolute file URI for a job's WAV: `${whisperCacheDir()}/recording-<jobId>.wav`. */
function wavPathForJob(jobId: string): string {
  return `${whisperCacheDir()}/${RECORDING_WAV_PREFIX}-${jobId}.wav`;
}

/**
 * Register the store-facing transcription callbacks (once, on app mount). Also
 * kicks the one-time startup sweep now that a callback exists to replay pending
 * cards onto — see {@link ensureTranscriptionStartup}.
 */
export function configureTranscription(cb: TranscriptionCallbacks): void {
  transcriptionCallbacks = cb;
  stopConsentListener ??= onCloudConsentGranted(() => void resumeConsentWaitingTakes());
  void ensureTranscriptionStartup();
}

/**
 * Re-queue the takes the drain parked for want of consent (GOO-654), after a consent write. Only the
 * live account's, and never one being discarded or held by the worker (see resumeCandidates); the
 * rest stay remembered for a later grant, and a session resume re-checks them regardless. The drain
 * asks again, so a grant that does not cover a take parks it again rather than sending it.
 */
async function resumeConsentWaitingTakes(): Promise<void> {
  const uid = activeUid();
  if (!uid || consentWaiting.size === 0) return;
  const heldJobId = workerJob?.jobId ?? null;
  const resumed = resumeCandidates(persistedJobs, uid, discardsInFlight, heldJobId).filter((job) =>
    consentWaiting.has(job.jobId),
  );
  if (resumed.length === 0) return;
  const resumedIds = new Set(resumed.map((job) => job.jobId));
  consentWaiting = new Set([...consentWaiting].filter((jobId) => !resumedIds.has(jobId)));
  for (const job of resumed) {
    notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
    queueState = enqueue(queueState, job);
  }
  void drainTranscriptions();
}

/**
 * Whether a job's card may be written for the account that is active NOW.
 *
 * The drain awaits preparation, transcription and upload with no session held across them. If
 * the account changes while that work is in flight, its failure and offline callbacks would
 * put the previous account's card back into a journal store the auth subscription has just
 * cleared (GOO-556). The drain itself is already owner-safe via `isDrainableBy`; this closes the
 * same gap for the cards.
 *
 * Takes the owner from the caller rather than looking the job up. An earlier version looked it
 * up in `persistedJobs` and let a missing job through, which a retry defeated: it awaits a
 * persist, a concurrent discard removes the job, and the lookup then found nothing and re-added
 * the previous account's card. Every caller already holds the job it is reporting on.
 *
 * The owner resolves through the merged-owner list (GOO-526). A caller can hold a copy stamped
 * before a proven merge re-owned the take: the worker's copy of the job it held during the merge,
 * or the owner a discard captured before it. The take is the live account's now, and so is its card.
 * Only the card: the drain's ownership checks and every submit keep the job's own `uid`.
 */
function cardBelongsToActiveSession(ownerUid: TranscriptionJob['uid']): boolean {
  return isDrainableBy({ uid: ownerAfterMerge(ownerUid, mergedOwners) }, activeUid());
}

/** Re-check ownership after a long await; see jobOwnershipAction. */
function ownershipBeforeSubmit(job: TranscriptionJob): JobOwnershipAction {
  return jobOwnershipAction(job.uid, activeUid());
}

/**
 * Apply a post-await ownership decision. Mutates queueState when the job must be parked or
 * deferred instead of submitted under the wrong account.
 */
function guardOwnershipBeforeSubmit(job: TranscriptionJob): 'proceed' | 'parked' | 'deferred' {
  const action = ownershipBeforeSubmit(job);
  if (action === 'defer') {
    queueState = deferJob(queueState, job.jobId);
    return 'deferred';
  }
  if (action === 'park') {
    queueState = parkJob(queueState, job.jobId);
    return 'parked';
  }
  return 'proceed';
}

function notifyPending(
  jobId: string,
  durationSec: number,
  promptId: string | null,
  createdAt: number,
  ownerUid: TranscriptionJob['uid'],
  status: 'transcribing' | 'consent' = 'transcribing',
): void {
  const cb = transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onPending(jobId, durationSec, promptId, createdAt, status);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onPending' } });
  }
}

function notifyFailed(jobId: string, error: string, ownerUid: TranscriptionJob['uid']): void {
  const cb = transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onFailed(jobId, error);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onFailed' } });
  }
}

function notifyOffline(jobId: string, ownerUid: TranscriptionJob['uid']): void {
  const cb = transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onOffline(jobId);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onOffline' } });
  }
}

async function notifyTranscribed(
  text: string,
  durationSec: number,
  promptId: string | null,
  jobId: string,
  clientKey: string,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
): Promise<void> {
  const cb = transcriptionCallbacks;
  // No callback ⇒ nothing can save this yet. Reject so the worker retains the
  // WAV + persisted meta and the job auto-retries on the next launch (once a
  // callback is wired), rather than being silently dropped.
  if (!cb) throw new Error('Transcription handler not configured');
  await cb.onTranscribed(text, durationSec, promptId, jobId, clientKey, subject, ownerUid);
}

async function notifyAudioUploaded(
  storagePath: string,
  durationSec: number,
  promptId: string | null,
  jobId: string,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
): Promise<void> {
  const cb = transcriptionCallbacks;
  // Same reasoning as notifyTranscribed: no callback ⇒ reject so the WAV +
  // persisted meta are retained and the job auto-retries once wired, instead of
  // silently dropping a long cloud take. Thrown with the shared constant because
  // shouldDiscardUploadedAudio matches on it — this rejection happens before any
  // RPC is issued, so it's one of the cases where deleting the object is safe.
  if (!cb) throw new Error(TRANSCRIPTION_HANDLER_UNCONFIGURED);
  await cb.onAudioUploaded(storagePath, durationSec, promptId, jobId, subject, ownerUid);
}

/** Null when no callbacks are wired yet, which drains nothing — the safe direction. */
function activeUid(): string | null {
  return transcriptionCallbacks?.currentUid() ?? null;
}

async function notifyAlreadySubmitted(
  jobId: string,
  ownerUid: TranscriptionJob['uid'],
): Promise<void> {
  const cb = transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    await cb.onAlreadySubmitted(jobId);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onAlreadySubmitted' } });
  }
}

/**
 * A job whose submit RPC already succeeded but queue cleanup did not finish.
 * Resolve the pending card and drop the WAV without re-transcribing or re-submitting.
 */
async function completeSubmittedJob(job: TranscriptionJob): Promise<void> {
  // Awaited, because onAlreadySubmitted reloads entries BEFORE dropping the pending
  // card — the resolve-after-insert ordering onTranscribed and onAudioUploaded already
  // follow. The dominant path here is a relaunch after a kill, where the store starts
  // empty (no persist middleware): resolving the card first would take the pending row
  // away with nothing yet in its place, so the take would blink out of the feed.
  await notifyAlreadySubmitted(job.jobId, job.uid);
  queueState = complete(queueState, job.jobId);
  await persistRemoveJob(job.jobId);
  await deleteWav(job.wavUri);
}

/**
 * Delete a just-uploaded `entry-audio` object after the admit that was supposed
 * to claim it failed. Callers MUST gate this on `shouldDiscardUploadedAudio` —
 * it is only safe for failures that prove no entry was admitted (gate
 * rejection, a server rejection raised before the entries insert, no callback
 * wired), never for a timeout or dropped connection whose outcome is unknown.
 *
 * Without this the WAV sits in the private bucket with no entry pointing at it
 * and no worker that will ever collect it — the bucket's residency contract is
 * "transient until the worker hands the audio to the provider", which only
 * holds for objects an admitted entry references. Orphans would otherwise
 * persist indefinitely.
 *
 * STRICTLY best-effort: bounded, and every failure is swallowed after a Sentry
 * report. The caller rethrows the ORIGINAL admit error immediately after, so a
 * cleanup problem can never mask or replace the real reason the job failed, and
 * the job still lands in the existing failure path with its local WAV +
 * persisted meta retained for Retry. Retry re-uploads to the SAME object key
 * (`storageObjectKey` is stable per job), so deleting here costs a retry
 * nothing.
 */
async function discardUploadedAudio(storagePath: string): Promise<void> {
  try {
    await withTimeout(
      deleteEntryAudio(storagePath),
      AUDIO_CLEANUP_TIMEOUT_MS,
      'Audio cleanup timed out.',
    );
  } catch (e) {
    if (__DEV__) {
      console.error('[goodparts] orphaned entry-audio cleanup failed:', {
        storagePath,
        message: (e as Error)?.message ?? String(e),
      });
    }
    // Worth knowing about — a failed cleanup means audio at rest with no entry
    // — but never worth failing the job over, so it stops here.
    Sentry.captureException(e, { tags: { flow: 'discardUploadedAudio' } });
  }
}

/**
 * PUT a job's completed WAV straight from disk to a signed Storage upload URL
 * via `expo-file-system`'s native `uploadAsync` (BINARY_CONTENT): on both iOS
 * (`URLSessionUploadTask(fromFile:)`) and Android (OkHttp `File.asRequestBody`)
 * this streams the file from disk to the network entirely on the native side —
 * the bytes are NEVER read into the JS heap.
 *
 * This replaces an earlier implementation that read the WAV into a base64
 * string (`FileSystem.readAsStringAsync`) and decoded it to a `Uint8Array`
 * before handing it to supabase-js's `upload()`. For a 30-minute take (the cap
 * this feature exists to support) that held a ~76 MB base64 JS string AND a
 * ~57 MB byte array alive simultaneously — real OOM risk on mid-range Android,
 * on exactly the long recordings the async-upload path exists to serve.
 *
 * Resolves false, having sent nothing, when `isDiscarded` is true after the size probe. That is
 * the last await before the audio leaves the device, so a discard confirmed while the target was
 * being minted or the file probed stops the upload before it starts.
 */
async function uploadWavFile(signedUrl: string, wavUri: string, isDiscarded: () => boolean): Promise<boolean> {
  // Cheap metadata-only equivalent of the old `bytes.length === 0` guard — a
  // size probe, not a read, so it doesn't reintroduce a heap load. Guards a
  // missing/empty WAV (e.g. concurrent cleanup) rather than uploading garbage.
  const info = await FileSystem.getInfoAsync(wavUri);
  if (!info.exists || info.size === 0) {
    throw new Error('Cannot upload empty audio');
  }
  if (isDiscarded()) return false;
  const result = await FileSystem.uploadAsync(signedUrl, wavUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': 'audio/wav' },
  });
  // The signed-upload endpoint resolves (doesn't reject) on a non-2xx same as
  // the model-download HTTP gate above — a non-2xx status must be treated as a
  // failed upload so it falls into the SAME retain-WAV/retry path as a thrown
  // network error, not silently treated as success.
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Audio upload failed (HTTP ${result.status}).`);
  }
  return true;
}

// The ONE place the durable set enters the process, which is why the WAV paths
// are refreshed here: every later consumer (hydrate, the drain, Retry, Discard)
// reads from `persistedJobs`, so normalizing at this boundary fixes all of them
// at once instead of each remembering to re-derive. See withCurrentWavPaths for
// why a persisted absolute path goes stale (GOO-353).
/**
 * False once the durable set has been read successfully; true when the read or the
 * parse failed. `readPersistedJobs` degrades to `[]` on error — correct for the
 * drain, which then simply has nothing to do — but indistinguishable from "no takes"
 * for anyone asking whether there is data at stake. {@link pendingTakeCount} needs
 * that distinction, so it is recorded rather than inferred from a length.
 */
let persistedJobsUnreadable = false;
/**
 * True once the startup sweep has read the durable set. Before then `persistedJobs` is an empty
 * placeholder, which says nothing about which owners the queue references; see referencedTakeUids.
 */
let persistedJobsLoaded = false;
/** Set when listing `recording-*.wav` fails — empty listing is not trustworthy. */
let wavListingUnreadable = false;

async function readPersistedJobs(): Promise<TranscriptionJob[]> {
  try {
    const raw = await AsyncStorage.getItem(TRANSCRIPTION_QUEUE_KEY);
    if (!raw) {
      // No key at all is a genuinely empty queue, not a failed read.
      persistedJobsUnreadable = false;
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      persistedJobsUnreadable = true;
      return [];
    }
    persistedJobsUnreadable = false;
    return withCurrentWavPaths(parsed as TranscriptionJob[], wavPathForJob);
  } catch (e) {
    persistedJobsUnreadable = true;
    Sentry.captureException(e, { tags: { flow: 'readPersistedQueue' } });
    return [];
  }
}

async function writePersistedJobs(jobs: TranscriptionJob[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(TRANSCRIPTION_QUEUE_KEY, JSON.stringify(jobs));
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'writePersistedQueue' } });
    return false;
  }
}

/** Append to the durable set (idempotent by jobId) and rewrite it. */
// Serialize durable-set writes: persistAddJob (stop path) and persistRemoveJob
// (background drain) both read-modify-write the shared persistedJobs snapshot,
// and AsyncStorage.setItem completion order isn't guaranteed — concurrent writes
// would lose-update and silently drop queued jobs (breaking kill-safety). Chain
// each op so the read + write run atomically w.r.t. the others.
let persistChain: Promise<void> = Promise.resolve();
function serializePersist(op: () => Promise<void>): Promise<void> {
  const run = persistChain.then(op, op); // run regardless of a prior rejection
  persistChain = run.catch(() => {});
  return run;
}

async function persistAddJob(job: TranscriptionJob): Promise<boolean> {
  let persisted = true;
  await serializePersist(async () => {
    if (persistedJobs.some((j) => j.jobId === job.jobId)) return;
    const before = persistedJobs;
    // Re-stamped when the write runs, not when the caller stamped it: a merge proven in between
    // whose re-stamp ran earlier on this chain would otherwise leave this copy under the anonymous
    // owner (GOO-526).
    persistedJobs = [...persistedJobs, ...restampMergedJobs([job], mergedOwners)];
    persisted = await writePersistedJobs(persistedJobs);
    if (!persisted) persistedJobs = before;
  });
  return persisted;
}

/**
 * Drop a jobId from the durable set and rewrite it (success / discard). Resolves false when
 * the write failed and the durable set was restored, so a discard can tell it didn't land.
 *
 * Also prunes `jobId` from `consentWaiting` when the removal lands: this is the one place every
 * path a job leaves the durable set for good (discard, terminal transcribe success, the "no
 * speech" purge) funnels through, so it is where `consentWaiting` stops growing without bound
 * over a long session (GOO-676 Copilot review). `consentWaitingTakeCount` already filters against
 * `persistedJobs`, so this prune is a memory bound, not a correctness fix on its own.
 */
async function persistRemoveJob(jobId: string): Promise<boolean> {
  let removed = true;
  await serializePersist(async () => {
    const before = persistedJobs;
    persistedJobs = persistedJobs.filter((j) => j.jobId !== jobId);
    removed = await writePersistedJobs(persistedJobs);
    if (!removed) persistedJobs = before;
  });
  if (removed) consentWaiting = pruneConsentWaiting(consentWaiting, jobId);
  return removed;
}

/** Stamp the server entry id onto a queued job immediately after submit succeeds. */
async function persistMarkSubmitted(jobId: string, entryId: string): Promise<void> {
  return serializePersist(async () => {
    const beforeJobs = persistedJobs;
    const beforeQueue = queueState;
    const patched = patchJobInSnapshots(queueState, persistedJobs, jobId, {
      submittedEntryId: entryId,
    });
    persistedJobs = patched.persisted;
    queueState = patched.queue;
    if (!(await writePersistedJobs(persistedJobs))) {
      persistedJobs = beforeJobs;
      // Only this job's patch is undone. The queue can change during the write (a discard takes
      // its job out), and restoring the snapshot from before it would put a discarded take back.
      // persistedJobs is safe to restore whole: its drain-time writers all run in this chain.
      queueState = revertJobPatch(queueState, beforeQueue, jobId);
    }
  });
}

/**
 * Record that a network-shaped attempt failed, so the retry budget survives a kill.
 *
 * Mirrors persistMarkSubmitted: the runtime queue and the durable set both carry the
 * job, so both have to be updated or a relaunch would read a stale count.
 */
async function persistNetworkAttempt(jobId: string, attempts: number): Promise<void> {
  return serializePersist(async () => {
    const beforeJobs = persistedJobs;
    const patched = patchJobInSnapshots(queueState, persistedJobs, jobId, {
      networkAttempts: attempts,
    });
    persistedJobs = patched.persisted;
    queueState = patched.queue;
    if (!(await writePersistedJobs(persistedJobs))) {
      // Roll back the DURABLE copy only, and keep the runtime bump (GOO-586).
      //
      // This is the opposite of persistMarkSubmitted, deliberately. There, reverting is the
      // safe direction: believing a take was submitted when the write did not land risks
      // submitting it twice. Here the safe direction is forward. The budget is what ends a
      // retry loop, and reverting it also reverted the in-memory count, so the drain's
      // `(job.networkAttempts ?? 0) + 1` computed 1 on every pass, shouldRetryTranscription
      // stayed true against MAX_NETWORK_ATTEMPTS, and the take re-armed a five-second timer
      // forever — uploading on every tick, for the life of the process, on a device whose
      // storage was already failing.
      //
      // A budget that survives only in memory is worth more than one that resets: the worst
      // case is a count lost at relaunch, which spends the budget again rather than never
      // spending it at all.
      persistedJobs = beforeJobs;
    }
  });
}

/** Called from the save path as soon as submit_entry / submit_audio_entry returns. */
export async function markJobSubmitted(jobId: string, entryId: string): Promise<void> {
  await persistMarkSubmitted(jobId, entryId);
}

/** Resolves false (after reporting) when the file could not be deleted; never rejects. */
async function deleteWav(wavUri: string): Promise<boolean> {
  try {
    await FileSystem.deleteAsync(wavUri, { idempotent: true });
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'deleteWav' } });
    return false;
  }
}

/** List jobIds of every `recording-*.wav` currently on disk. */
async function listRecordingWavJobIds(): Promise<string[]> {
  try {
    const dir = whisperCacheDir();
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      wavListingUnreadable = false;
      return [];
    }
    const names = await FileSystem.readDirectoryAsync(dir);
    const pattern = new RegExp(`^${RECORDING_WAV_PREFIX}-(.+)\\.wav$`);
    const ids: string[] = [];
    for (const name of names) {
      const match = pattern.exec(name);
      if (match) ids.push(match[1]);
    }
    wavListingUnreadable = false;
    return ids;
  } catch (e) {
    wavListingUnreadable = true;
    Sentry.captureException(e, { tags: { flow: 'listRecordingWavs' } });
    return [];
  }
}

/**
 * expo-network resolves its native module at import-eval time, so a static import
 * takes the bundle down when the module is absent (see useNetworkStatus). Lazy-require
 * inside try/catch so a missing module degrades to "assume online" instead of wedging
 * the queue as permanently-offline.
 */
function loadNetwork(): typeof import('expo-network') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-network');
  } catch {
    return null;
  }
}

/**
 * Best-effort connectivity check for the background worker. Defaults to ONLINE when
 * expo-network is unavailable or the probe throws, so a missing module can never queue
 * every take offline forever (it degrades to the pre-existing fail-on-upload path).
 */
async function isOnlineNow(): Promise<boolean> {
  const Network = loadNetwork();
  if (!Network) return true;
  try {
    return isOnline(await Network.getNetworkStateAsync());
  } catch {
    return true;
  }
}

// One-shot reconnect listener: registered when a cloud job is deferred offline, it
// re-drains the queue the moment connectivity returns, then removes itself so it never
// leaks or fires again for an already-drained queue.
let reconnectSub: { remove: () => void } | null = null;
function registerReconnectDrain(): void {
  if (reconnectSub) return; // already waiting for reconnect
  const Network = loadNetwork();
  if (!Network) return;
  reconnectSub = Network.addNetworkStateListener((state) => {
    if (!isOnline(state)) return;
    if (reconnectSub) {
      reconnectSub.remove();
      reconnectSub = null;
    }
    void drainTranscriptions();
  });
}

// The pending automatic re-drain, or null. Only ever one: the drain re-reads the whole
// queue when it wakes, so a second timer could only race the first to do the same work.
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Wake the worker after a network failure's backoff.
 *
 * Deliberately separate from {@link registerReconnectDrain}, which only fires on a
 * connectivity TRANSITION and so never fires for a failure that happened while the
 * device stayed nominally online — the exact shape of GOODPARTS-IOS-16, where the
 * request never left the device but the network never went down.
 *
 * The newest request wins, replacing any timer already pending. Keeping the first
 * instead would break the backoff whenever the two recoveries interleave: a reconnect
 * re-drain that fails again asks for the LONGER next delay, and an earlier timer still
 * standing would fire well before it — spending the whole budget in a few seconds when
 * the point of the budget is to span the ~22 second recovery seen in production.
 * Only one job is ever waiting (the drain breaks after deferring), so the most recent
 * request is always the most current view of that job's remaining budget.
 */
function scheduleTranscriptionRetry(delayMs: number): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void drainTranscriptions();
  }, delayMs);
}

/**
 * The job the worker holds, from capturing it until it moves past it, with a promise that settles
 * when it does. A discard waits on this before deleting anything (see discardJobArtifacts), and
 * aborts `controller` first (see abortWorkerJob).
 */
let workerJob: {
  jobId: string;
  released: Promise<void>;
  release: () => void;
  controller: AbortController;
} | null = null;

/** Hold a job for the worker. The signal is aborted when a discard is confirmed on it. */
function holdWorkerJob(jobId: string): AbortSignal {
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = new AbortController();
  workerJob = { jobId, released, release, controller };
  return controller.signal;
}

/**
 * Abort the held job's signal when it is this take. The cloud engine passes the signal to its
 * request, so a take discarded before the send is not sent, and a request already in flight is
 * dropped instead of the discard waiting on it (a stalled request has no timeout of its own).
 */
function abortWorkerJob(jobId: string): void {
  if (workerJob?.jobId === jobId) workerJob.controller.abort();
}

function releaseWorkerJob(): void {
  const held = workerJob;
  workerJob = null;
  held?.release();
}

function workerReleased(jobId: string): Promise<void> {
  return workerJob?.jobId === jobId ? workerJob.released : Promise.resolve();
}

/**
 * Single-flight background worker. Drains the FIFO, transcribing one job at a
 * time on whisper's one context. On success: save the entry, drop the job +
 * WAV. On failure (transcribe error / timeout / no-speech / save): retain the
 * WAV + persisted meta for Retry / relaunch. Re-entrant callers (enqueue, Retry,
 * startup) no-op while a drain is running; the loop picks up jobs added
 * mid-flight because it re-reads `queueState` each iteration.
 */
async function drainTranscriptions(): Promise<void> {
  if (transcribeInFlight) return;
  transcribeInFlight = true;
  try {
    for (;;) {
      // Every way out of an iteration comes back here or reaches the finally below, so these two
      // releases cover each `continue` and `break` without one per exit.
      releaseWorkerJob();
      const next = startNext(queueState);
      queueState = next.state;
      const job = next.job;
      if (!job) break;
      const discardSignal = holdWorkerJob(job.jobId);

      // "No session yet" and "not this session's job" are different conditions and must
      // not share a branch. Parking is TERMINAL for this process — a parked job leaves the
      // runtime queue and nothing re-enqueues it until the next launch — so parking on a
      // merely-unknown uid would strand every queued take on every cold start, since the
      // startup sweep runs on mount before auth bootstrap has resolved a uid.
      const uid = activeUid();
      if (!uid) {
        // Defer: keep the job in the queue and stop the pass. No job can drain without a
        // session, so there is nothing further to try. resumeTranscriptionForSession()
        // re-kicks this once a uid exists.
        queueState = deferJob(queueState, job.jobId);
        break;
      }
      if (!isDrainableBy(job, uid)) {
        // Known to belong to someone else: admitting it would file a prior user's audio
        // under the current account. Parked, not failed — WAV and persisted record kept,
        // no error card — and drainable again if that account returns, or once a proven
        // merge re-owns it to the account that is live (adoptMergedTakes). Parking also takes
        // it out of the runtime queue, without which the drain would meet it at the head
        // and loop on it forever.
        queueState = parkJob(queueState, job.jobId);
        continue;
      }

      if (isAlreadySubmitted(job)) {
        const ownership = guardOwnershipBeforeSubmit(job);
        if (ownership === 'deferred') break;
        if (ownership === 'parked') continue;
        try {
          await completeSubmittedJob(job);
        } catch (e) {
          if (__DEV__) {
            console.error('[goodparts] submitted-job cleanup failed:', {
              jobId: job.jobId,
              message: (e as Error)?.message ?? String(e),
            });
          }
          Sentry.captureException(e, { tags: { flow: 'completeSubmittedJob' } });
          notifyFailed(job.jobId, 'Could not finish saving. Please try again.', job.uid);
          queueState = failJob(queueState, job.jobId);
        }
        continue;
      }

      // Active transcriber must be ready before we hand it the job. Routed
      // through the Transcriber port (not the whisper-specific ensureContext())
      // so a cloud-active build never touches the whisper model here. Normally
      // already prepared by the recording that produced this job; on relaunch
      // it may not be initialized yet, so lazily prepare it (bounded) so
      // rehydrated survivors auto-transcribe rather than instantly failing. For
      // whisper, prepare() IS ensureContext() and already short-circuits
      // instantly once the context is cached in memory, so this is
      // behavior-identical to the previous ad-hoc context-variable fast path.
      // Resolved once for the gates below, and again below the gates: `let`, not `const`, because
      // the consent-gate await can complete a preference hydration that was still in flight when
      // this iteration started, and the object used to prepare()/transcribe() must reflect it
      // rather than whatever the selector returned before hydration landed. Unreachable today
      // (activeTranscriberId() ignores the stored choice entirely while
      // ON_DEVICE_TRANSCRIPTION_SELECTABLE is false — see registry.ts), but the two resolutions
      // keep this correct once that flag flips on.
      let transcriber = getActiveTranscriber();
      // The id the gates below evaluate. Compared against the re-resolution after the gates: if a
      // hydration lands mid-await and flips the active engine, `transcriber` at that point would be
      // an engine the gates never ran against — an on-device grant (or no grant needed at all)
      // would silently authorize a cloud upload. Comparing ids, not object identity, is the whole
      // point: it is exactly the engine identity the consent/offline checks reasoned about.
      const gatedTranscriberId = transcriber.id;

      // Consent gate (GOO-654): nothing goes to the cloud engine unless the take's owner holds
      // consent for the CURRENT disclosure. A bumped CLOUD_CONSENT_VERSION leaves every take queued
      // before the update without it. Such a take waits, like an offline one, rather than failing:
      // parked (WAV, record and retry budget untouched, card invites consent) and remembered, so the
      // next consent write re-queues it (resumeConsentWaitingTakes). Parking also takes it out of
      // the runtime queue, so the drain checks it once per pass rather than looping on it.
      // Relaunch and Retry reach this without the recording UI, where the prompt lives; the prompt
      // also opens from the waiting card, and accepting it drains the take.
      if (transcriber.id === 'cloudAssemblyAI') {
        const consented = await hasCloudConsentForTake(job);
        // The session can rotate while that AsyncStorage read is pending (the ownership check at
        // the head of this iteration is now stale): re-check ownership against the CURRENT session
        // before acting on the result, and park or defer exactly as that earlier check would.
        // Otherwise a job owned by A could pass this gate on A's grant and then transcribe/upload
        // under B once the await resolves.
        const ownership = guardOwnershipBeforeSubmit(job);
        if (ownership === 'deferred') break;
        if (ownership === 'parked') continue;
        if (!consented) {
          Sentry.addBreadcrumb({
            category: 'transcription',
            level: 'info',
            message: 'take waiting for cloud consent',
            data: { jobId: job.jobId },
          });
          notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid, 'consent');
          consentWaiting = new Set([...consentWaiting, job.jobId]);
          queueState = parkJob(queueState, job.jobId);
          continue;
        }
      }

      // Offline gate (§9.5): a cloud upload needs connectivity. When offline, don't
      // attempt a doomed upload — mark the card 'offline' (not failed), leave the job at
      // the head of the queue via defer(), register a one-shot reconnect re-drain, and
      // stop this pass. On-device whisper never needs the network, so it never queues.
      if (
        transcriber.id === 'cloudAssemblyAI' &&
        shouldQueueForLater({ engine: 'cloudAssemblyAI', online: await isOnlineNow() })
      ) {
        notifyOffline(job.jobId, job.uid);
        queueState = deferJob(queueState, job.jobId);
        registerReconnectDrain();
        break;
      }

      // Re-resolve at the point of use, below every gate's await: see the comment on the first
      // resolution above.
      transcriber = getActiveTranscriber();

      // If a preference hydration landed during one of the gate awaits above, `transcriber` here
      // can now disagree with `gatedTranscriberId` — the engine the consent/offline checks actually
      // evaluated. Using it anyway would mean an on-device (or already-cloud-consented) gate result
      // authorizing a DIFFERENT engine's upload, which is exactly the privacy hole this guards:
      // a take could reach the cloud without the consent gate ever having evaluated the cloud
      // engine. Fix, not workaround: defer this job (it stays at the head of the runtime queue,
      // `activeId` cleared) and `continue` so the very next loop iteration re-evaluates it from the
      // top — ownership check, consent gate and offline gate all re-run against whatever engine is
      // now active. This provably cannot spin: `getActiveTranscriber()` only changes when a
      // preference hydration resolves, which happens at most once per app session, so this branch
      // can defer-and-retry the same job at most once before the two resolutions agree.
      if (transcriber.id !== gatedTranscriberId) {
        queueState = deferJob(queueState, job.jobId);
        continue;
      }

      let ready = true;
      try {
        await withTimeout(
          transcriber.prepare(),
          CONTEXT_READY_TIMEOUT_MS,
          'Could not start transcription. Please try again.',
        );
      } catch {
        ready = false;
      }
      if (!ready) {
        notifyFailed(job.jobId, 'Could not start transcription. Please try again.', job.uid);
        queueState = failJob(queueState, job.jobId);
        continue;
      }

      // A discard confirmed on this take (a Retry handed it here first) is waiting for the worker
      // to let go before it deletes anything. Let go before the upload or transcribe starts, again
      // below before any audio is sent and before the take is handed to the save callback, and
      // after every failure-path await, rather than send or save a take the user has discarded.
      // No card update: the discard settles the card. That handoff is the point of no return: the
      // save's own awaits (the store's session read, then the RPC) run after it and are not
      // recalled, so a discard confirmed after the handoff waits for the save and then removes
      // what is left.
      if (discardsInFlight.has(job.jobId)) {
        queueState = failJob(queueState, job.jobId);
        continue;
      }

      try {
        if (
          shouldUseAsyncTranscription({
            engine: transcriber.id,
            durationSec: job.durationSec,
          })
        ) {
          // Long cloud take: upload the WAV to Storage and admit an audio-first
          // entry instead of transcribing locally — AssemblyAI transcribes it
          // async server-side and the transcript arrives through the entry's
          // own Realtime pipeline (status 'transcribing' -> ... -> 'enriched').
          // Any failure here (missing uid, upload, RPC) falls through to the
          // SAME catch below: WAV + persisted job retained for Retry, exactly
          // like a failed local transcribe.
          // storageObjectKey mixes createdAt into the key so a jobId that
          // recurs after an app restart (transcriptionSeq resets when the
          // queue is empty at startup) can never upsert over an unrelated
          // take's still-pending audio — see its doc in transcriptionQueue.ts.
          // createEntryAudioUploadUrl derives the `{uid}/…` prefix from the session
          // and refuses outright when that session is not the account that
          // recorded this take (job.uid) — so a job drained after an account
          // switch uploads nothing, rather than placing the previous account's
          // audio under the new account's readable prefix (GOO-557). That refusal,
          // like any other failure there, lands in the SAME catch below with the
          // WAV and job retained.
          // Mint + transfer share ONE timeout budget (not one each) so the
          // whole async-upload leg stays bounded by UPLOAD_TIMEOUT_MS, same as
          // the single-call byte-upload this replaced.
          let ownership = guardOwnershipBeforeSubmit(job);
          if (ownership === 'deferred') break;
          if (ownership === 'parked') continue;
          // The discard gate is read again inside that budget, after minting and before any audio
          // is sent (uploadWavFile checks it after its last await): a discard confirmed while the
          // target was minted sends nothing, and the leg resolves null.
          const path = await withTimeout(
            (async () => {
              const target = await createEntryAudioUploadUrl(storageObjectKey(job), job.uid ?? null);
              const sent = await uploadWavFile(target.signedUrl, job.wavUri, () => discardsInFlight.has(job.jobId));
              return sent ? target.path : null;
            })(),
            UPLOAD_TIMEOUT_MS,
            'Upload timed out. Please try again.',
          );
          if (path === null || discardsInFlight.has(job.jobId)) {
            // Let go without deleting the object, whether or not this attempt uploaded it. This
            // attempt issued no admit, but the key is the same on every attempt of this job
            // (storageObjectKey, upserted), so an earlier attempt's admit that timed out may still
            // have committed an entry that points at it. shouldDiscardUploadedAudio keeps the
            // object whenever that cannot be ruled out, and so does this: a kept object is one
            // orphan in a private bucket, a wrong delete strands a saved entry on missing audio.
            queueState = failJob(queueState, job.jobId);
            continue;
          }
          ownership = guardOwnershipBeforeSubmit(job);
          if (ownership === 'deferred') break;
          if (ownership === 'parked') continue;
          try {
            await notifyAudioUploaded(path, job.durationSec, job.promptId, job.jobId, subjectForJob(job), job.uid ?? null);
          } catch (e) {
            // The WAV may be in Storage with no entry claiming it (typically the
            // RPC hit the trial/quota gate). Nothing server-side will ever
            // collect an unreferenced object, so remove it here before falling
            // into the shared failure path below — but ONLY when the failure
            // proves no entry was admitted. A timeout or dropped connection
            // doesn't: the RPC can still commit after the client gives up, and
            // deleting then would strand a real entry on missing audio. See
            // shouldDiscardUploadedAudio for the full rationale. Best-effort
            // either way, and the original error is rethrown untouched so the
            // card copy + retain/retry semantics for the LOCAL WAV and the
            // persisted job are exactly as before.
            if (shouldDiscardUploadedAudio(e)) {
              await discardUploadedAudio(path);
            }
            throw e;
          }
          // Handoff complete: drop the pending card + the local WAV exactly
          // like a successful transcribe — the entry's own pipeline card takes
          // over from here.
          queueState = complete(queueState, job.jobId);
          await persistRemoveJob(job.jobId);
          await deleteWav(job.wavUri);
          continue;
        }

        // getActiveTranscriber().transcribe() aborts the native op
        // (handle.stop()) if the timeout fires, so a timed-out transcribe is
        // cancelled before the NEXT job re-enters whisper's single context.
        const text = await transcriber.transcribe(job.wavUri, {
          language: 'en',
          // Aborted by a discard confirmed on this take (abortWorkerJob). The cloud engine checks
          // it before the request and hands it to the request, so a take discarded before the send
          // is not sent and a request in flight is dropped rather than holding up the discard.
          signal: discardSignal,
          // The recording account, re-checked by the cloud engine immediately before the request
          // (GOO-654): the ownership gate above this block ran before the awaits inside
          // transcribe() (WAV read, session resolution), so it is stale by the time the request
          // would go out. See TranscribeOwnershipMismatchError below.
          expectedUid: job.uid ?? null,
        });
        if (discardsInFlight.has(job.jobId)) {
          queueState = failJob(queueState, job.jobId);
          continue;
        }
        if (!text) {
          // No speech is TERMINAL, not retriable: re-transcribing runs whisper
          // over the same silence for the same empty result, and retaining the
          // WAV would re-transcribe it on every relaunch forever. Surface the
          // "no speech" card, then PURGE (drop the WAV + persisted meta) so it
          // can't loop. Not a Sentry error — silence is a normal outcome.
          notifyFailed(job.jobId, NO_SPEECH_MESSAGE, job.uid);
          queueState = failJob(queueState, job.jobId);
          await persistRemoveJob(job.jobId);
          await deleteWav(job.wavUri);
          continue;
        }
        // Save the entry. The save path (store.addEntry) bounds the irreversible
        // submit itself and treats the post-submit refresh as best-effort, so a
        // slow reload can't turn a SUCCESSFUL save into a failure->retry->
        // duplicate. A rejection here means the submit genuinely failed (or the
        // gate blocked it) -> routed to onFailed below, WAV retained for Retry.
        // storageObjectKey is reused as the submit idempotency key, not just as an
        // audio object name: it is `${jobId}-${createdAt}`, both stamped once and
        // persisted on the job, so a Retry of THIS job re-derives the identical value
        // and the server resolves it to the entry already admitted. The audio path
        // already relies on that property for its own upload key.
        const ownership = guardOwnershipBeforeSubmit(job);
        if (ownership === 'deferred') break;
        if (ownership === 'parked') continue;
        await notifyTranscribed(
          text,
          job.durationSec,
          job.promptId,
          job.jobId,
          storageObjectKey(job),
          // Not `job.subject`: jobs persisted before this field existed have no such
          // key and must submit as free takes — see subjectForJob.
          subjectForJob(job),
          // The recording account, not the live one (GOO-557).
          job.uid ?? null,
        );
        // Success: drop from runtime queue + durable set, then delete the WAV.
        queueState = complete(queueState, job.jobId);
        await persistRemoveJob(job.jobId);
        await deleteWav(job.wavUri);
      } catch (e) {
        // A discard confirmed while this attempt ran is waiting for the worker to let go, and it
        // settles the card. No failure card over it, no report, and no retry of a take being
        // deleted. An engine that stopped for the discard (its signal, above) lands here too.
        if (discardsInFlight.has(job.jobId)) {
          queueState = failJob(queueState, job.jobId);
          continue;
        }
        // The cloud engine's own last-instant re-check refused to send (GOO-654): the live
        // session was no longer this take's owner by the time transcribe() reached the request.
        // Same treatment as every other ownership check in this function — parked or deferred for
        // the take's own owner, never failed, and never reported (the guard working as intended).
        if (e instanceof TranscribeOwnershipMismatchError) {
          const ownership = guardOwnershipBeforeSubmit(job);
          if (ownership === 'deferred') break;
          // 'parked' or (rarely) 'proceed' — activeUid() can already agree with job.uid again by
          // the time we re-check, even though the engine caught a live session that briefly
          // disagreed. Either way nothing was sent, so park conservatively rather than treat a
          // caught cross-account attempt as safe to retry immediately.
          queueState = parkJob(queueState, job.jobId);
          continue;
        }
        // A save gated by the server trial/quota is EXPECTED, not a defect: the
        // take transcribed fine but submit_entry rejected (the user hit the
        // paywall). Skip the Sentry report and show a save-specific card message
        // (Retry-after-subscribe), instead of a raw 'trial_exhausted' code under a
        // misleading "couldn't transcribe". Either way the WAV + meta are RETAINED.
        const gated = isExpectedGateRejection(e);
        if (__DEV__) {
          console.error('[goodparts] background transcription failed:', {
            jobId: job.jobId,
            message: (e as Error)?.message ?? String(e),
          });
        }

        // Not every failure is final. A request that never left the device, or a 5xx,
        // is the far end saying "not now" rather than "no" — and until this existed
        // both were treated identically to a missing file. GOODPARTS-IOS-16 is the
        // shape of it: the same edge function answered 200 twenty-two seconds after
        // the take had already been marked failed and handed to the user to deal with.
        const kind = classifyTranscriptionFailure(e, gated);
        const attempts = (job.networkAttempts ?? 0) + 1;
        if (shouldRetryTranscription(kind, attempts)) {
          // No notify: the card stays "Transcribing your entry…", which is the truth —
          // the take is still being worked on. Announcing a blip that clears in five
          // seconds is precisely the noise this exists to remove.
          Sentry.addBreadcrumb({
            category: 'transcription',
            level: 'info',
            message: 'retrying a network-shaped transcription failure',
            data: { jobId: job.jobId, attempts },
          });
          await persistNetworkAttempt(job.jobId, attempts);
          // Read again after the write: a discard confirmed during it holds the take now. Let go
          // of the job instead of deferring it, which would keep it queued and schedule a retry
          // that drains a take whose WAV and record the discard is about to delete.
          if (discardsInFlight.has(job.jobId)) {
            queueState = failJob(queueState, job.jobId);
            continue;
          }
          queueState = deferJob(queueState, job.jobId);
          // Both recoveries, because they cover different failures: the reconnect hook
          // catches a real offline→online transition, the timer catches a blip that
          // never moved the connectivity state. Whichever fires first re-drains; the
          // other then finds the work already done and no-ops.
          registerReconnectDrain();
          scheduleTranscriptionRetry(retryDelayMs(attempts));
          // Break rather than continue: defer leaves the job at the head of the queue,
          // so looping would re-pick it immediately and spend the whole budget in one
          // tight loop with none of the waiting that makes a retry worth doing.
          break;
        }

        // session_mismatch is not reported either: the server refused this take because the
        // session is no longer the account that recorded it, which is the guard working. The
        // WAV and job are retained like any other failure, so the take is still retryable once
        // its own account is signed in again (GOO-557).
        if (!gated && !isSessionMismatch(e)) {
          // A cloud non-2xx carries its status / proxy headers / body snippet on the
          // error (transcribeDiagnostics); empty for every other failure (GOO-480).
          const context = transcriptionSentryContext(e);
          Sentry.captureException(e, {
            tags: { flow: 'drainTranscriptions', ...context.tags },
            extra: context.extra,
          });
        }
        notifyFailed(
          job.jobId,
          gated ? SAVE_GATE_MESSAGE : normalizeRecordingError(e, 'Transcription failed'),
          job.uid,
        );
        // Failure: drop from the runtime queue but RETAIN the WAV + persisted
        // meta so Retry re-transcribes the same file and relaunch auto-retries.
        queueState = failJob(queueState, job.jobId);
      }
    }
  } finally {
    releaseWorkerJob();
    transcribeInFlight = false;
  }
}

/**
 * Write the WAV, enqueue a job, persist it, and emit the pending card — the
 * synchronous handoff from a stopped recording to the background queue. Kicks
 * the worker but never awaits transcription.
 */
async function enqueueTranscription(
  chunks: Uint8Array[],
  durationSec: number,
  promptId: string | null,
  subject: ReflectSubjectRef | null,
  onStateChange: (state: Partial<RecordingState>) => void,
  owns: () => boolean,
  /** The account captured when this take STARTED; see activeOwnerUid. */
  ownerUid: string | null,
): Promise<void> {
  const wavChunks = chunks.length > 0 ? wavFileChunks(chunks, PCM_SAMPLE_RATE) : null;
  if (!wavChunks) {
    // Nothing captured — surface the transient banner only if we still own the
    // UI (a newer recording may have claimed it during capture.stop()).
    if (owns()) {
      safeNotify(onStateChange, { error: NO_SPEECH_MESSAGE, isRecording: false, isTranscribing: false });
    }
    return;
  }

  // Ensure the startup sweep has seeded transcriptionSeq past any persisted
  // survivor BEFORE minting a jobId — otherwise a recording stopped before
  // startup finishes could mint an id that collides with a rehydrated job, and
  // enqueue's jobId-idempotency would silently drop this recording. Normally
  // already resolved (startup runs on mount), so this awaits an instant promise.
  await ensureTranscriptionStartup();
  const jobId = nextJobId();
  const wavUri = wavPathForJob(jobId);
  // The ONLY wall-clock read on the stop path — stamped once and carried onto the
  // job + pending card so persisted job, card, and feed order share one value.
  const createdAt = Date.now();

  await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true });
  // Stream header + PCM chunks through a FileHandle instead of one base64 string
  // (GOO-492): the old writeAsStringAsync path shipped ~2.67 base64 chars per PCM
  // byte across the bridge — ~77 M chars for a 30-minute take — with a full-WAV
  // Uint8Array behind it. writeBytes is synchronous JSI; each chunk crosses by
  // reference and the peak transient on this path is one mic chunk.
  const wavFile = new File(wavUri);
  wavFile.create({ overwrite: true, intermediates: true });
  const handle = wavFile.open(FileMode.Truncate);
  try {
    for (const part of wavChunks) handle.writeBytes(part);
  } finally {
    handle.close();
  }

  // Stamped at creation, from the session that actually recorded it. Never re-derived
  // later: by the time the worker drains this job the current uid may have rotated, and
  // reading it then is exactly the leak this field exists to prevent.
  // The account the take started under, not whichever is live after the stop path's awaits.
  // Falls back to the live uid only when there was no session at all when recording began, the
  // same stamp this line always used.
  // The one exception to "never re-derived" is a proven merge (GOO-526): a take started under an
  // anonymous account whose journal has since moved into a permanent account is that account's,
  // so the start-time owner is stamped through the merged-owner list.
  // Stamped through restampMergedJobs rather than ownerAfterMerge alone, so a re-owned take also
  // records the account it was recorded under, whose consent covers it (GOO-654).
  const [job] = restampMergedJobs(
    [{ jobId, wavUri, durationSec, promptId, subject, createdAt, uid: ownerUid ?? activeUid() }],
    mergedOwners,
  );
  const persisted = await persistAddJob(job);
  // A merge proven while the add waited on the persist chain re-stamped the durable copy there;
  // the runtime copy gets the same stamp here.
  const queued = restampMergedJobs([job], mergedOwners)[0];
  queueState = queueAfterPersistAdd(queueState, queued, persisted);
  if (!persisted) {
    await deleteWav(wavUri);
    if (owns()) {
      safeNotify(onStateChange, {
        error: 'Could not save your recording. Try again.',
        isRecording: false,
        isTranscribing: false,
      });
    }
    return;
  }
  notifyPending(jobId, durationSec, promptId, createdAt, queued.uid);
  void drainTranscriptions();
}

/**
 * Re-enqueue a previously failed job (same jobId + on-disk WAV), re-emit its
 * pending card (upserts it back to 'transcribing'), and kick the worker. The WAV
 * + persisted meta were retained on failure.
 *
 * Resolves 'missing' when there is no durable record left to retry — the caller must
 * handle that rather than assume the retry took. A pending card only ever exists
 * because a job record existed when it was replayed, so a miss here means the
 * record was removed since (a discard race, or a corrupt queue): the audio is
 * gone and no amount of retrying brings it back. Silently returning stranded the
 * user, and now that the failed take owns a panel in the app-wide top bar rather
 * than a card they can scroll past, it stranded them on every tab.
 */
/**
 * How many takes are still on this device without an entry row of their own —
 * queued, mid-transcription, or failed and awaiting Retry.
 *
 * Exposed for the sign-in guard (GOO-354). A queued take is invisible to any
 * server-side count because no `entries` row exists yet, and it is more fragile
 * than one that does: the WAV is on disk and the job carries the uid that recorded
 * it, so a session switch leaves `isDrainableBy` rejecting it forever.
 *
 * Counts EVERY persisted job rather than filtering to the current uid. An
 * over-count only makes the guard more cautious, which is the safe direction; an
 * under-count loses a recording.
 */
export async function pendingTakeCount(): Promise<number | null> {
  // Await the startup sweep first. `persistedJobs` is empty until it hydrates from
  // AsyncStorage, so reading it early reports zero takes on a device that has
  // several — and zero is exactly the answer that lets the sign-in proceed. The
  // sweep is memoized, so this is a no-op once it has run.
  await ensureTranscriptionStartup();
  // null, not 0, when the durable set could not be read. A storage or parse failure
  // leaves `persistedJobs` empty, which is indistinguishable from a device with no
  // takes — and answering 0 there waves through the exact session switch this count
  // exists to stop.
  return resolvedPendingTakeCount(
    persistedJobs.length,
    persistedJobsUnreadable,
    wavListingUnreadable,
  );
}

/**
 * How many takes are, right now, parked waiting for their owner's cloud-consent grant
 * (GOO-654) rather than merely queued, transcribing, offline, failed, or owned by another
 * account. A strict subset of {@link pendingTakeCount}.
 *
 * Exposed so copy naming "the waiting recording" can tell whether a consent grant is actually
 * what would unblock it — an ordinary pending take needs nothing from the user, a failed one
 * needs Retry, and a take owned by another account may not even be rendered in this session, so
 * none of those are satisfied by "tap Review cloud transcription" (GOO-676).
 *
 * Always a number, never null: `consentWaiting` is in-memory only, so there is no
 * unreadable-storage case here to distinguish from zero the way {@link pendingTakeCount} must.
 *
 * Counts only ids `liveConsentWaitingIds` still finds in `persistedJobs` and owned by the
 * active account — not raw set size. `consentWaiting` only grows on its own (see
 * `pruneConsentWaiting`'s doc comment); without this filter a discarded waiting take, or one
 * left behind by a session switch, would still be counted here and could send the sign-in
 * warning looking for a consent card that is gone or belongs to someone else (GOO-676 Copilot
 * review).
 */
export async function consentWaitingTakeCount(): Promise<number> {
  await ensureTranscriptionStartup();
  return liveConsentWaitingIds(consentWaiting, persistedJobs, activeUid()).length;
}

export async function retryTranscription(jobId: string): Promise<RetryOutcome> {
  const before = planRetry(jobId, persistedJobs, discardsInFlight);
  if (before.outcome !== 'retrying') return reportUnretried(jobId, before.outcome);
  // A manual Retry is the user deciding to try again, so it gets a fresh network
  // budget. Without the reset, a take whose automatic retries were already spent
  // would fail terminally on the very next blip, every time it was retried.
  await persistNetworkAttempt(jobId, 0);
  // Decided again after the await. A discard confirmed on this card while the reset was being
  // written holds the take now, and re-enqueueing it would hand the worker a take being deleted.
  const plan = planRetry(jobId, persistedJobs, discardsInFlight);
  if (plan.outcome !== 'retrying') return reportUnretried(jobId, plan.outcome);
  const { job } = plan;
  queueState = enqueue(queueState, { ...job, networkAttempts: 0 });
  notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
  void drainTranscriptions();
  return 'retrying';
}

/** A retry that found no record is reported: a card should not outlive its record. */
function reportUnretried<T extends Exclude<RetryOutcome, 'retrying'>>(jobId: string, outcome: T): T {
  if (outcome === 'missing') {
    Sentry.captureException(new Error(`retryTranscription: no persisted job for ${jobId}`), {
      tags: { flow: 'retryTranscription' },
    });
  }
  return outcome;
}

/**
 * Discard a failed job: drop it from the runtime queue + durable set and delete
 * its WAV. (The store drops the pending card via resolvePendingTranscription.)
 *
 * Resolves 'discarded' only when BOTH the WAV and the durable record are gone. The pending card
 * is the take's only Retry/Discard surface, so the caller keeps it otherwise. The WAV goes first
 * and the order lives in discardJobArtifacts, where it is tested: a failed delete leaves the take
 * whole and Retry still finds its record, and a record write that fails after the WAV is gone
 * is reported as 'record-kept'. A second Discard finishes that, and the next launch purges it.
 *
 * The take is gated from the first synchronous line until the discard settles: Retry and the
 * session resume leave it alone, and a worker already holding it (because a Retry got there first)
 * lets go before its next irreversible step, which the discard waits for before deleting. A
 * second call for the same take joins the first, so the gate cannot end while one still runs.
 */
export function discardTranscription(jobId: string): Promise<DiscardOutcome> {
  const running = discardsInFlight.get(jobId);
  if (running) return running;
  // Both read before failJob takes the job out of the queue; see discardRestoredCardMessage.
  const wasQueued = isQueued(queueState, jobId);
  const ownerUid = persistedJobs.find((j) => j.jobId === jobId)?.uid;
  queueState = failJob(queueState, jobId);
  const run = discardJobArtifacts(jobId, persistedJobs, {
    workerReleased,
    deleteWav,
    removeRecord: persistRemoveJob,
    wavPathForJob,
  })
    .then((outcome) => {
      const restored = discardRestoredCardMessage(outcome, wasQueued);
      if (restored) notifyFailed(jobId, restored, ownerUid);
      return outcome;
    })
    .finally(() => {
      const next = new Map(discardsInFlight);
      next.delete(jobId);
      discardsInFlight = next;
    });
  discardsInFlight = new Map(discardsInFlight).set(jobId, run);
  // After the gate is set, so a worker whose request this drops finds the discard when it lands.
  abortWorkerJob(jobId);
  return run;
}

/**
 * The owners the queue references, for evicting merged-owner pairs no take needs any more. Null
 * until the startup sweep has read the durable set, and while it is unreadable: nothing is then known
 * to be unreferenced, and a pair evicted on that guess would strand the takes it re-owns.
 */
function referencedTakeUids(): ReadonlySet<string> | null {
  if (!persistedJobsLoaded || persistedJobsUnreadable) return null;
  const uids = [...persistedJobs, ...queueState.queue].map((job) => job.uid);
  return new Set(uids.filter((uid): uid is string => typeof uid === 'string' && uid.length > 0));
}

function reportUnreadableMergedOwners(): void {
  Sentry.captureMessage('merged take owners unreadable', {
    level: 'warning',
    tags: { flow: 'readMergedOwners' },
  });
}

/**
 * Reads the stored merged-owner list into memory, keeping every pair memory already has. Run by the
 * startup sweep before its resume, so a take whose re-stamp never reached the durable set before a
 * kill is re-owned on this launch. A failed read leaves memory as it is.
 */
async function loadMergedOwners(): Promise<void> {
  try {
    const { owners, corrupt } = parseMergedTakeOwners(
      await AsyncStorage.getItem(MERGED_TAKE_OWNERS_KEY),
    );
    if (corrupt) reportUnreadableMergedOwners();
    mergedOwners = unionMergedTakeOwners(mergedOwners, owners, null);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'readMergedOwners' } });
  }
}

/**
 * Makes the merged-owner list in memory durable: reads what is stored, merges memory over it, and
 * writes the union. Serialized on its own chain rather than the queue's, so a sign-in waiting on it
 * never waits behind the drain's queue writes. Resolves true once memory's list is on disk, false
 * when it is not; never rejects.
 *
 * A failed read writes nothing: the stored list may hold pairs this process never loaded, and a write
 * from memory alone would drop them. A stored value that is not a list at all is reported and
 * replaced, since nothing in it can be recovered and keeping it would block every later merge.
 */
function persistMergedOwners(): Promise<boolean> {
  const run = mergedOwnersChain.then(writeMergedOwners, writeMergedOwners);
  mergedOwnersChain = run.catch(() => false);
  return run;
}

async function writeMergedOwners(): Promise<boolean> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(MERGED_TAKE_OWNERS_KEY);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'readMergedOwners' } });
    return false;
  }
  const { owners, corrupt } = parseMergedTakeOwners(raw);
  if (corrupt) reportUnreadableMergedOwners();
  mergedOwners = unionMergedTakeOwners(mergedOwners, owners, referencedTakeUids());
  const serialized = serializeMergedTakeOwners(mergedOwners);
  if (serialized === raw) return true;
  try {
    await AsyncStorage.setItem(MERGED_TAKE_OWNERS_KEY, serialized);
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'writeMergedOwners' } });
    return false;
  }
}

/**
 * Re-owns the takes still queued under a merged anonymous account to the account its journal moved
 * into (GOO-526). Called by auth.ts, only with a pair `mergedTakeOwnerFor` proved.
 *
 * The pair goes into memory at once, so a take stopped from here on is stamped with the new owner,
 * and a card the drain reports for a stale copy still reaches the user. The queue's re-stamp and the
 * resumes that give the takes their cards run in the background. The promise is the durable write of
 * the pair: false when it did not land, or when the pair conflicts with a recorded merge (one
 * destination per source, one hop), which leaves the takes as they are. Never rejects.
 */
export function adoptMergedTakes(owner: MergedTakeOwner): Promise<boolean> {
  const next = withMergedTakeOwner(mergedOwners, owner, referencedTakeUids());
  if (!next.some((listed) => listed.from === owner.from && listed.to === owner.to)) {
    Sentry.captureMessage('merged take owner conflicts with a recorded merge', {
      level: 'warning',
      tags: { flow: 'mergedTakeOwner' },
    });
    return Promise.resolve(false);
  }
  mergedOwners = next;
  void restampAndResume();
  return persistMergedOwners();
}

/**
 * The background half of adoptMergedTakes: re-stamp both queue snapshots, then resume, a second time
 * when the worker held a take. The first resume gives every re-owned take its card and leaves the
 * held one alone. The worker's copy of that one still names the old owner, so it parks at its next
 * ownership check (or reports through a card that resolves through the list), and the resume after
 * the worker lets go queues the re-stamped copy. Reports and never throws.
 */
async function restampAndResume(): Promise<void> {
  try {
    await ensureTranscriptionStartup();
    await serializePersist(() => restampAndAdopt(null));
    const held = workerJob?.jobId ?? null;
    await resumeTranscriptionForSession();
    if (held === null) return;
    await workerReleased(held);
    await resumeTranscriptionForSession();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'adoptMergedTakes' } });
  }
}

/**
 * One persist-chain op: re-stamp both queue snapshots through the merged-owner list, then, for a
 * resume, adopt ownerless jobs for `uid` while it is still the live account. Run on the chain so a
 * write that lands meanwhile (a stop's add, a submitted mark) is not overwritten by an older
 * snapshot. Writes nothing when nothing changed.
 *
 * A failed write keeps the re-stamp in memory, where the drain needs it and every later write carries
 * it to disk, and undoes only the adoption, as before. A relaunch re-stamps again from the stored list.
 */
async function restampAndAdopt(uid: string | null): Promise<void> {
  const restamped = restampMergedSnapshots(queueState, persistedJobs, mergedOwners);
  queueState = restamped.queue;
  const next =
    uid !== null && activeUid() === uid
      ? adoptOwnerlessJobs(restamped.persisted, uid)
      : restamped.persisted;
  if (next === persistedJobs) return;
  persistedJobs = next;
  if (!(await writePersistedJobs(next))) persistedJobs = restamped.persisted;
}

/**
 * Stamps every ownerless take with `uid`, the anonymous account a merge claim is being minted from,
 * before the sign-in switches away from it (GOO-526). A take recorded with no session at all would
 * otherwise be adopted by whichever account resumes next, even when the merge is never proven;
 * stamped, it moves only with that account's other takes. A failed write keeps the stamp in memory,
 * where the sign-in that follows needs it, and later writes carry it to disk.
 */
export async function adoptOwnerlessTakesFor(uid: string): Promise<void> {
  await ensureTranscriptionStartup();
  await serializePersist(async () => {
    const queued = adoptOwnerlessJobs(queueState.queue, uid);
    if (queued !== queueState.queue) queueState = { ...queueState, queue: queued };
    const next = adoptOwnerlessJobs(persistedJobs, uid);
    if (next === persistedJobs) return;
    persistedJobs = next;
    await writePersistedJobs(next);
  });
}

/**
 * Do the session-dependent half of startup, and re-do it whenever the session changes.
 *
 * Split out of {@link runStartupSweep} because that runs on app mount, before auth has
 * resolved a uid, and three of its steps only make sense once one exists:
 *
 *  - **Ownership adoption** for jobs persisted before the `uid` field. With no uid there
 *    is nobody to adopt them to, and the sweep is memoized, so doing it there would
 *    strand every legacy take permanently.
 *  - **Pending cards.** A card replayed before attribution could show the next user a
 *    previous user's take, on a card the drain then never resolves.
 *  - **The drain**, which declines everything while the uid is unknown.
 *
 * Idempotent and safe to call repeatedly: `enqueue` is keyed by jobId, `notifyPending`
 * upserts its card, and the drain is single-flight. Called after the sweep and again on
 * every uid change (see RecordingProvider), which is what lets a parked take resume when
 * its account signs back in.
 */
export async function resumeTranscriptionForSession(): Promise<void> {
  const uid = activeUid();
  if (!uid) return;

  try {
    await ensureTranscriptionStartup();
    // Re-checked after every await below, not just once at the top. Startup and the adoption
    // write can both outlast an account switch, and `notifyPending` puts a card straight into
    // the journal store — so a replay that resumed for the previous account would repopulate
    // the list the store's auth subscription has just cleared, visible under the new account
    // (GOO-556). The resume RecordingProvider starts for the account now active replays that
    // account's jobs instead.
    if (activeUid() !== uid) return;

    // Re-stamp the takes of merged accounts (GOO-526) and adopt jobs written before `uid`
    // existed. On the persist chain, so a write landing meanwhile is not overwritten by this
    // snapshot; it writes nothing when nothing changed, so a normal launch performs no write.
    await serializePersist(() => restampAndAdopt(uid));
    if (activeUid() !== uid) return;

    // Only this session's takes re-enter the runtime queue and get a card. A foreign job
    // stays in `persistedJobs` — recoverable if that account returns, or once a proven merge
    // re-owns it — but is invisible and inert here. A take being discarded stays out of both.
    //
    // The take the worker holds is the one difference between the two: it keeps its card, because
    // the user is watching it transcribe and the provider clears every card on the uid change a
    // merge causes, but it is not queued a second time behind the worker. See resumeCandidates.
    const heldJobId = workerJob?.jobId ?? null;
    for (const job of resumeCandidates(persistedJobs, uid, discardsInFlight, heldJobId)) {
      queueState = enqueue(queueState, job);
    }
    for (const job of resumeCardCandidates(persistedJobs, uid, discardsInFlight)) {
      notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
    }

    void drainTranscriptions();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'resumeTranscriptionForSession' } });
  }
}

/** Runs the startup sweep at most once (memoized). */
function ensureTranscriptionStartup(): Promise<void> {
  if (!startupPromise) startupPromise = runStartupSweep();
  return startupPromise;
}

/**
 * Startup rebuild + self-clean (runs once, after a callback is registered):
 *  1. read the persisted durable set,
 *  2. seed the jobId counter past every surviving id (collision-safety),
 *  3. hydrate the queue from persisted jobs whose WAV still exists; purge the
 *     rest from persistence,
 *  4. replay a pending card for each survivor so the feed repopulates,
 *  5. sweep orphaned `recording-*.wav` (on disk but not persisted) to stop
 *     killed/failed jobs leaking WAV files,
 *  6. kick the worker to auto-retry survivors.
 */
async function runStartupSweep(): Promise<void> {
  try {
    persistedJobs = await readPersistedJobs();
    persistedJobsLoaded = true;
    // Before the resume below, so a take whose re-stamp never reached the durable set is re-owned
    // from the stored list on this launch (GOO-526).
    await loadMergedOwners();
    transcriptionSeq = persistedJobs.reduce(
      (max, j) => Math.max(max, Number(j.jobId) || 0),
      0,
    );

    const existingWavJobIds = await listRecordingWavJobIds();
    const { state } = hydrate(persistedJobs, existingWavJobIds);
    // Deliberately does NOT populate `queueState`. resumeTranscriptionForSession() does
    // that, from the ADOPTED persistedJobs, and it must be the only writer here: `enqueue`
    // is idempotent by jobId, so a pre-adoption copy placed in the queue now would WIN
    // over the adopted one later. The stale copy still carries no uid, isDrainableBy
    // rejects it, and the drain parks it — defeating adoption entirely and stranding the
    // legacy take this migration exists to rescue.
    //
    // `state.queue` is still used below, for the persistence purge and the orphan-WAV
    // survivor set. Both are uid-independent and neither needs the runtime queue.
    // Purge persisted jobs whose WAV is gone (dropped survivors).
    if (planStartupPersistedRewrite(wavListingUnreadable, persistedJobs.length, state.queue.length) === 'rewrite') {
      const before = persistedJobs;
      persistedJobs = state.queue;
      if (!(await writePersistedJobs(persistedJobs))) persistedJobs = before;
    }

    // Pending cards and the drain are BOTH session-dependent, so neither happens here:
    // this runs on mount, before auth has resolved a uid. Replaying a card for a job we
    // cannot yet attribute would show the next user a previous user's take (its duration,
    // prompt and timestamp) on a card that then never resolves, because the drain would
    // decline the job. resumeTranscriptionForSession() does both once a uid exists.

    for (const orphanId of planOrphanWavDeletions(
      existingWavJobIds,
      state.queue.map((j) => j.jobId),
      persistedJobs.map((j) => j.jobId),
      persistedJobsUnreadable,
      wavListingUnreadable,
    )) {
      await deleteWav(wavPathForJob(orphanId));
    }

    // Orphan cleanup above is uid-independent (a WAV with no persisted job belongs to
    // nobody), so it stays here. Everything session-dependent is deferred.
    void resumeTranscriptionForSession();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'transcriptionStartup' } });
  }
}

export interface StartRecordingCallbacks {
  /** Fired once when the recording crosses the soft-warn threshold so the UI can hint the user. */
  onApproachingLimit?: (secondsRemaining: number) => void;
  /**
   * Fired when the recording stops without an explicit `stopRecording()` call
   * (max-duration cap, app backgrounding). The caller is responsible for
   * persisting the result via this callback — there is no return-value path
   * for non-user-initiated stops.
   */
  onAutoStop?: (result: RecordingResult | null, reason: AutoStopReason) => void;
}

/** A live mic capture: `start()` opens the PCM stream, `stop()` closes it and
 *  returns the accumulated PCM byte chunks (ready to assemble into a WAV). */
interface ActiveCapture {
  start: () => Promise<void>;
  stop: () => Promise<Uint8Array[]>;
}

let capture: ActiveCapture | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let trackedDuration = 0;
let warnFired = false;
let isProcessingStop = false;
let appStateSubscription: { remove: () => void } | null = null;
// GOO-500 (Android): transient audio focus held for the take + the focus-change
// subscription that ends it honestly when another app takes the microphone.
let audioFocusUnsub: (() => void) | null = null;
// A stop-worthy focus event that landed BEFORE `capture` was committed (the
// native 'silenced' event is edge-triggered and never re-fires) — applied the
// moment the take goes live, cleared on every teardown.
let pendingFocusInterrupt: string | null = null;
let appStateLast: AppStateStatus = 'active';
// Armed on Android when 'background' arrives; fires the auto-stop only if the app
// has not come back to 'active' within the grace window. A runtime-permission
// dialog, the Google account picker or the Play Billing sheet pause the Activity
// (and so emit 'background') without the user leaving — those must not end the
// take (GOO-482). Cleared by every teardown path so a late fire can't detach a
// newer recording.
let armedAutoStopTimer: ReturnType<typeof setTimeout> | null = null;
let autoStopInFlight: Promise<void> | null = null;
// Keep-awake tag held for the lifetime of a take. Without it the Android screen
// timeout (30 s default) pauses the Activity, which reads as 'background' and
// ended every take longer than half a minute on release builds — dev builds masked
// it because Expo's dev tools hold their own keep-awake (GOO-482).
const RECORDING_KEEP_AWAKE_TAG = 'goodparts.recording';
// Monotonic id for the current recording. Each recording's teardown paths
// capture this at detach time and no-op when it's stale, so a late auto-stop or
// finalize can't flip a newer recording's audio session.
let recordingGeneration = 0;
// Single-flight guard for startRecording: set synchronously before the first
// await so a fast double-tap / programmatic retry can't spin up a second mic
// stream and orphan the first (which would leak its interval + native work).
let startInFlight = false;
// Set when stopRecording is called while a start is still in flight (capture not
// yet assigned). The in-flight start honors it and tears itself down instead of
// going live, so a stop tapped right after record isn't silently swallowed.
let stopRequested = false;
// Generation that most recently put the iOS audio session into record mode. A
// finalize restores the session ONLY when its own generation still owns it — the
// precise "who holds the live session right now" signal, so a stale finalize
// can't flip the session off under a newer recording. (LiveAudioStream is a
// singleton, but start drains any in-flight auto-stop first, so only one capture
// is ever live at a time.)
let audioSessionGeneration = 0;
// Prompt attribution for the CURRENT live recording, captured at START time and
// copied onto the transcription job at stop (so it reflects the prompt the user
// was answering when they began, not whatever is active when the background job
// later saves). Read at detach — covers auto-stop too.
let activePromptId: string | null = null;
/** The subject the LIVE take is reflecting on, captured at start beside
 *  {@link activePromptId} and cleared with it. Null for a free take (GOO-375). */
let activeSubject: ReflectSubjectRef | null = null;
/**
 * The account the LIVE take belongs to, captured when the user started recording and cleared
 * with {@link activePromptId}. Stamped onto the job at stop instead of reading the live uid
 * then: stopping, detaching and writing the WAV all await, so an account switch in that window
 * would otherwise stamp this take as the NEW account's — and the save names the job's account
 * to the server, which would then accept it (GOO-557).
 */
let activeOwnerUid: string | null = null;

// Bound the native/network awaits in startRecording so a stall can't leave
// startInFlight latched true forever (which would brick the mic button). The
// model download itself is NOT bounded here — it's warmed in the background by
// RecordingProvider + onboarding (and the record affordance gates on readiness), so a
// slow ensureContext() at record time means something is wrong and the user should get
// a retryable error, not a hang.
const CONTEXT_READY_TIMEOUT_MS = 60_000;
const AUDIO_SESSION_TIMEOUT_MS = 10_000;
const CAPTURE_START_TIMEOUT_MS = 15_000;
// Generous — the first-ever request shows the OS permission dialog and the user
// may take a while to respond. Bounded only so a wedged native bridge can't latch
// startInFlight forever; the underlying request keeps running, so a grant still
// takes effect on the next tap.
const PERMISSION_TIMEOUT_MS = 60_000;
// How long a new start waits for an in-flight auto-stop finalize to drain before
// enabling record mode. Bounded so a hung whisper transcribe can't latch the
// start, but long enough that a normal finalize completes its session restore
// first (and frees the singleton mic stream).
const AUTO_STOP_DRAIN_TIMEOUT_MS = 30_000;

/**
 * Reject after `ms` if `promise` hasn't settled, so a wedged native/network call
 * can't hold a guard open indefinitely. The underlying promise keeps running
 * (e.g. an in-flight model download still completes for next time).
 */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(t); resolve(value); },
      (error) => { clearTimeout(t); reject(error); }
    );
  });
}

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

// The on-device Whisper engine as a Transcriber. Wraps existing internals; no
// logic change. Phase 2 adds a sibling cloud impl and getActiveTranscriber()
// selects between them.
const whisperTranscriber: Transcriber = {
  id: 'whisperOnDevice',
  isReady: isWhisperModelDownloaded,
  prepare: async (onProgress) => {
    await ensureContext(onProgress);
  },
  transcribe: transcribeWithWhisper,
  release: () => {
    context = null;
  },
};

// Phase 1: whisper is the only implemented engine, so the selector always
// resolves to it. Phase 3 threads the user's stored choice in as the first arg.
function getActiveTranscriber(): Transcriber {
  switch (activeTranscriberId()) {
    case 'cloudAssemblyAI':
      return cloudAssemblyAITranscriber;
    case 'whisperOnDevice':
    default:
      return whisperTranscriber;
  }
}

/**
 * Emit a state update without letting a throwing consumer callback abort native
 * teardown. onStateChange is caller-supplied (React/Zustand setState) and can
 * throw on a render/selector error, so every emit must be isolated — otherwise
 * a throw mid-teardown leaks the mic stream or strands the iOS audio session.
 */
function safeNotify(
  onStateChange: (state: Partial<RecordingState>) => void,
  state: Partial<RecordingState>
): void {
  try {
    onStateChange(state);
  } catch (e) {
    // Never let teardown break: even the error report is wrapped, since a
    // throwing Sentry call here would re-propagate and skip native cleanup.
    try {
      Sentry.captureException(e, { tags: { flow: 'onStateChange' } });
    } catch {
      /* swallow — teardown must continue */
    }
  }
}

/** Open a 16 kHz mono 16-bit PCM stream from the mic and buffer its chunks. */
function createPcmCapture(onLevel: (level: number) => void): ActiveCapture {
  // Decode each base64 chunk to bytes as it arrives rather than buffering the
  // base64 strings: a 16-bit UTF-16 JS string costs ~2 bytes per base64 char
  // (~2.67 bytes per PCM byte), so decoding on arrival keeps the long-lived
  // capture buffer ~1 byte per PCM byte — meaningfully lower peak memory for a
  // long, unattended recording running up to the duration cap.
  const chunks: Uint8Array[] = [];
  let sub: { remove: () => void } | null = null;
  let stopped = false;
  // Android-specific: the native module skips the first two buffers and its
  // stop() is a void flag-set, so buffer size sets both head loss and tail clip,
  // and a short drain after stop keeps the in-flight buffer (GOO-483).
  const tuning = pcmCaptureTuning(Platform.OS);
  return {
    async start() {
      // AWAITED: on Android init() rejects ("AudioRecord initialization failed")
      // when the mic is held exclusively or the HAL refuses the config, and then
      // start() is a silent no-op. Unawaited, that was an unhandled rejection,
      // the timer ran for the whole take, and the user got "Didn't catch any
      // speech". Rethrown with user-facing copy; the native error rides along as
      // `cause` so the single Sentry capture in startRecording keeps it. (iOS
      // init() returns nothing — awaiting undefined is a no-op there.)
      try {
        await LiveAudioStream.init({
          sampleRate: PCM_SAMPLE_RATE,
          channels: 1,
          bitsPerSample: 16,
          audioSource: ANDROID_AUDIO_SOURCE_VOICE_RECOGNITION,
          bufferSize: tuning.bufferSize,
          wavFile: '', // we assemble the WAV ourselves in finalize
        });
      } catch (e) {
        throw new Error(PCM_INIT_FAILED_MESSAGE, { cause: e });
      }
      sub = LiveAudioStream.on('data', (chunk: string) => {
        if (stopped) return;
        const bytes = base64ToBytes(chunk);
        chunks.push(bytes);
        onLevel(pcm16Level(bytes));
      });
      LiveAudioStream.start();
    },
    async stop() {
      // Set `stopped` only AFTER stop() resolves: the native stream can flush a
      // final buffered chunk during the stop await, and dropping it would clip
      // the last fraction of a second of audio. Removing the listener below then
      // guarantees no further pushes regardless of the flag.
      try {
        await LiveAudioStream.stop();
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'pcmStreamStop' } });
      }
      // Android's stop() resolves before the recording thread has returned from
      // its blocking read; that read's buffer is emitted afterwards, and the
      // thread's finally releases the AudioRecord. Keep listening long enough to
      // catch the buffer and to let the release run before a new take can init().
      if (tuning.stopDrainMs > 0) await sleep(tuning.stopDrainMs);
      stopped = true;
      if (sub) {
        try { sub.remove(); } catch { /* best effort */ }
        sub = null;
      }
      return chunks;
    },
  };
}

/**
 * GOO-500: drop the focus-change subscription and give transient audio focus
 * back so paused media can resume. Best effort; safe to call when never taken.
 */
function releaseAudioFocus(): void {
  pendingFocusInterrupt = null;
  if (audioFocusUnsub) {
    try { audioFocusUnsub(); } catch { /* best effort */ }
    audioFocusUnsub = null;
  }
  abandonRecordingFocus();
}

function clearArmedAutoStop(): void {
  if (armedAutoStopTimer) { clearTimeout(armedAutoStopTimer); armedAutoStopTimer = null; }
}

/** Best-effort: a failed keep-awake must never fail the take. */
function holdScreenAwake(): void {
  activateKeepAwakeAsync(RECORDING_KEEP_AWAKE_TAG).catch((e) => {
    Sentry.captureException(e, { tags: { flow: 'keepAwakeActivate' } });
  });
}

function releaseScreenAwake(): void {
  deactivateKeepAwake(RECORDING_KEEP_AWAKE_TAG).catch((e) => {
    Sentry.captureException(e, { tags: { flow: 'keepAwakeDeactivate' } });
  });
}

function resetRecorderState(): void {
  if (timer) { clearInterval(timer); timer = null; }
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  releaseAudioFocus();
  clearArmedAutoStop();
  releaseScreenAwake();
  capture = null;
  isProcessingStop = false;
  trackedDuration = 0;
  warnFired = false;
  activePromptId = null;
  activeSubject = null;
  activeOwnerUid = null;
  appStateLast = 'active';
  // Clear any leftover auto-stop promise. If a prior recording's
  // finalize hangs (transcription stuck), leaving this set blocks the
  // next manual `stopRecording()` from running, silently losing the
  // new recording.
  autoStopInFlight = null;
}

async function restoreAudioSession(): Promise<void> {
  try {
    // Bounded: every caller awaits this, and a wedged native call here must not
    // latch a start guard or hang a teardown path (the enable call is bounded
    // for the same reason). Best-effort — failure is logged, not surfaced.
    await withTimeout(
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }),
      AUDIO_SESSION_TIMEOUT_MS,
      'audio session restore timed out'
    );
  } catch (e) {
    // Throw-proof: this runs in teardown/finally paths, so even the error report
    // is wrapped — a throwing Sentry call must not reject restoreAudioSession.
    try {
      Sentry.captureException(e, {
        tags: {
          module: 'recording',
          phase: 'teardown',
          operation: 'audio_mode_restore',
          flow: 'audioModeRestore',
        },
        level: 'warning',
      });
    } catch {
      /* best-effort restore; don't mask a successful transcription */
    }
  }
}

/**
 * Stop-path finalize (fast, no transcribe await). Detaches capture, frees the
 * audio session, writes the WAV, enqueues a background job, and emits the
 * optimistic pending card — then returns. The record button goes idle instantly;
 * transcription runs later in {@link drainTranscriptions}.
 *
 * Transcription is decoupled from the session, so the generation model
 * (`owns()`) now guards ONLY the live-session concerns — the audio-session
 * restore and any transient UI error emit — never the enqueue (a superseded stop
 * still persists its audio; the job's jobId-scoped WAV can't collide).
 */
async function finalizeRecording(
  activeCapture: ActiveCapture,
  capturedDuration: number,
  promptId: string | null,
  subject: ReflectSubjectRef | null,
  onStateChange: (state: Partial<RecordingState>) => void,
  gen: number,
  ownerUid: string | null,
): Promise<void> {
  // Hero returns to idle the instant capture stops — "transcribing" now lives
  // per-card in the feed, not on the record button.
  safeNotify(onStateChange, { isRecording: false, isTranscribing: false });
  // Fresh check (not a snapshot): a newer recording may claim the live session
  // during the capture.stop() await. Keyed on audioSessionGeneration = "who holds
  // the live session right now".
  const owns = () => gen === audioSessionGeneration;
  try {
    const chunks = await activeCapture.stop();
    // Free the mic session immediately — but only if a newer recording hasn't
    // already claimed + re-enabled it (restoring then would flip it off under the
    // new live recording). The transcription enqueue below proceeds regardless.
    if (owns()) await restoreAudioSession();

    await enqueueTranscription(chunks, capturedDuration, promptId, subject, onStateChange, owns, ownerUid);
  } catch (e) {
    const err = e as { message?: string; code?: string };
    if (__DEV__) {
      console.error('[goodparts] stop/enqueue failed:', {
        message: err?.message ?? String(e),
        code: err?.code,
        name: (e as Error)?.name,
      });
    }
    Sentry.captureException(e, { tags: { flow: 'stopRecording', code: err?.code } });
    // Only surface to the user if we still own the UI — a superseded finalize
    // must not flip the newer live recording out of its recording state.
    if (owns()) {
      safeNotify(onStateChange, {
        error: normalizeRecordingError(e, 'Transcription failed'),
        isRecording: false,
        isTranscribing: false,
      });
    }
  } finally {
    isProcessingStop = false;
  }
}

function detachRunningCapture(): {
  activeCapture: ActiveCapture;
  capturedDuration: number;
  gen: number;
  promptId: string | null;
  subject: ReflectSubjectRef | null;
  ownerUid: string | null;
} | null {
  if (!capture) return null;
  const detached = {
    activeCapture: capture,
    capturedDuration: trackedDuration,
    gen: recordingGeneration,
    promptId: activePromptId,
    subject: activeSubject,
    ownerUid: activeOwnerUid,
  };
  capture = null;
  isProcessingStop = true;
  if (timer) { clearInterval(timer); timer = null; }
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  releaseAudioFocus();
  clearArmedAutoStop();
  releaseScreenAwake();
  return detached;
}

async function triggerAutoStop(
  reason: AutoStopReason,
  onStateChange: (state: Partial<RecordingState>) => void,
  onAutoStop?: (result: RecordingResult | null, reason: AutoStopReason) => void
): Promise<void> {
  if (autoStopInFlight) return;
  const detached = detachRunningCapture();
  if (!detached) return;

  addAppBreadcrumb('recording', 'Recording auto-stopped', {
    durationSec: detached.capturedDuration,
    reason,
  });

  autoStopInFlight = finalizeRecording(
    detached.activeCapture,
    detached.capturedDuration,
    detached.promptId,
    detached.subject,
    onStateChange,
    detached.gen,
    detached.ownerUid,
  ).finally(() => {
    autoStopInFlight = null;
  });

  await autoStopInFlight;
  // The entry is saved by the background worker (onTranscribed), not here — the
  // auto-stop finalize only enqueues. onAutoStop fires with `null` so the caller
  // can surface a "recording saved, transcribing…" hint without a result.
  if (onAutoStop) {
    try {
      onAutoStop(null, reason);
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'autoStopCallback' } });
    }
  }
}

export async function startRecording(
  onStateChange: (state: Partial<RecordingState>) => void,
  callbacks: StartRecordingCallbacks = {},
  promptId: string | null = null,
  subject: ReflectSubjectRef | null = null
): Promise<void> {
  // Single-flight: bail synchronously (BEFORE the first await) if a start is
  // already running. The UI's isRecording guard can't catch a fast double-tap
  // because isRecording only flips true partway through this function; without
  // this flag a second call would orphan the first capture's mic stream and
  // leak its forever-ticking interval.
  if (startInFlight) return;
  startInFlight = true;
  // Read before the first await, with the start guard: the account the user was in when they
  // tapped record. Everything below awaits permission, model preparation and the native start,
  // and a switch landing in there must not re-attribute the take (GOO-557).
  const ownerAtStart = activeUid();
  // New recording generation. Teardown side-effects capture this and no-op once
  // a newer recording supersedes them, so a stale finalize/auto-stop can't flip
  // this recording's audio session.
  const myGen = ++recordingGeneration;
  // Captured locally so the catch tears down THIS call's capture, never the
  // module global (which a later recording could legitimately own).
  let active: ActiveCapture | null = null;

  // Clear any stale cancel request from a prior cycle so it can't abort this
  // deliberate start before honoring a genuinely new one below.
  stopRequested = false;

  try {
    if (capture) {
      // Fire-and-forget the prior capture's stop(): awaiting a hung native stop()
      // here would wedge startInFlight true and brick all future recordings. The
      // generation bump above makes its finalize no-op, so it can't corrupt this
      // recording.
      const prev = capture;
      capture = null;
      prev.stop().catch((e) => Sentry.captureException(e, { tags: { flow: 'recordingTeardown' } }));
    }

    if (isProcessingStop) {
      // stopRecording crashed before its finally block could clear this flag.
      isProcessingStop = false;
    }
    // Let any in-flight auto-stop finalize DRAIN before we enable record mode, so
    // its capture.stop() frees the singleton mic stream and its
    // restoreAudioSession() (allowsRecording:false) lands BEFORE our
    // setAudioModeAsync(true) — instead of racing it. Bounded: a hung whisper
    // transcribe must not latch startInFlight true. If it times out, the
    // generation guard still keeps the late orphan from flipping our session.
    const pendingAutoStop = autoStopInFlight;
    autoStopInFlight = null;
    if (pendingAutoStop) {
      try {
        await withTimeout(pendingAutoStop, AUTO_STOP_DRAIN_TIMEOUT_MS, 'auto-stop drain timed out');
      } catch {
        /* orphan slow or failed — proceed; generation guard neutralizes it */
      }
    }

    // Bounded like the other native awaits so a wedged permission bridge can't
    // latch startInFlight true and brick the mic button (the finally clears it).
    const permission = await withTimeout(
      AudioModule.requestRecordingPermissionsAsync(),
      PERMISSION_TIMEOUT_MS,
      'Could not request microphone permission. Please try again.'
    );
    if (!permission.granted) {
      // Clear isRecording/isTranscribing too: a just-superseded finalize may have
      // emitted isTranscribing:true and skipped its own reset (it no longer owns
      // the session), so this new start is now the UI owner and must land a
      // terminal state — otherwise the UI stays stuck "transcribing".
      safeNotify(onStateChange, { error: 'Microphone permission denied', isRecording: false, isTranscribing: false });
      return;
    }

    // The active transcriber must be ready (RecordingProvider warms it + the
    // record affordance gates on readiness, but call defensively — returns
    // immediately if already prepared). Routed through the port, not the
    // whisper-specific ensureContext(), so a cloud-active build never triggers
    // a whisper model download here; for whisper prepare() IS ensureContext().
    // Init FIRST so a slow first-run init doesn't hold the global iOS audio
    // session in record mode while nothing is recording yet.
    //
    // Deliberately NOT locally try/caught: prepare() resolves or throws (never
    // resolves falsy, so there's no separate "not ready" case to branch on),
    // and letting the rejection propagate to the outer catch (below) preserves
    // its Sentry report + myGen-guarded UI reset — a local catch here would
    // silently skip both.
    await withTimeout(
      getActiveTranscriber().prepare(),
      CONTEXT_READY_TIMEOUT_MS,
      'Could not start transcription. Please try again.'
    );

    // SDK 56 requires the global audio session to allow recording BEFORE the mic
    // stream starts — otherwise iOS throws RecordingDisabledException. The PCM
    // stream lib does not configure the AVAudioSession itself, so we keep this.
    // Claim session ownership BEFORE enabling it, so an orphan finalize that
    // resolves DURING the setAudioModeAsync(true) await sees the bumped
    // generation and skips its restore instead of flipping the session off under
    // us. Claimed only after permission + the transcriber's prepare() pass, so
    // an early bail still leaves ownership with the prior recording; if the
    // enable throws, the catch restores.
    audioSessionGeneration = myGen;
    await withTimeout(
      setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }),
      AUDIO_SESSION_TIMEOUT_MS,
      'Could not start recording. Please try again.'
    );

    active = createPcmCapture((level) => {
      // Ignore startup, draining buffers, and callbacks from a superseded take.
      if (capture === active && myGen === recordingGeneration) {
        safeNotify(onStateChange, { audioLevel: { level, at: Date.now() } });
      }
    });

    // Reset UI + counters BEFORE starting capture.
    trackedDuration = 0;
    warnFired = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
    releaseAudioFocus();
    clearArmedAutoStop();
    appStateLast = AppState.currentState;
    safeNotify(onStateChange, { isRecording: true, isTranscribing: false, duration: 0, partialTranscript: '', error: null });
    // GOO-500 (Android; 'unavailable' elsewhere): take transient audio focus
    // BEFORE capture starts so other media pauses instead of playing into the
    // first moments of the take, and the API 29+ silenced-recording callback is
    // registered before any audio flows (a take started mid-call is silenced
    // from its very first buffer). A call DURING the take surfaces as transient
    // loss; a call BEFORE it denies the request outright and is caught by the
    // 'silenced' event instead — a denied request never enters the focus stack,
    // so no loss event can fire for it. Denied focus is non-fatal: the take
    // still records. Only a genuine DENIAL is breadcrumbed — 'unavailable' is
    // every iOS take and must stay silent. Every failure/teardown path below
    // runs releaseAudioFocus(), so a failed start cannot leak the focus.
    const focusOutcome = requestRecordingFocus();
    if (focusOutcome === 'denied') {
      addAppBreadcrumb('recording', 'Transient audio focus denied', undefined, 'warning');
    }
    pendingFocusInterrupt = null;
    audioFocusUnsub = subscribeAudioFocusChange((type) => {
      if (audioFocusStopAction(type) !== 'stop') return;
      if (capture === active) {
        addAppBreadcrumb('recording', 'Recording interrupted by audio focus loss', { type });
        void triggerAutoStop('interrupted', onStateChange, callbacks.onAutoStop);
      } else {
        // `capture` is committed only after start() resolves, and the native
        // 'silenced' event is edge-triggered — it never re-fires. Dropping an
        // event in that window would leave a mid-call take recording HAL
        // silence to the cap, so LATCH it and apply it the moment the take
        // goes live below. Teardown paths clear the latch.
        pendingFocusInterrupt = type;
      }
    });

    addAppBreadcrumb('recording', 'Recording started');
    // Bounded like the other native awaits — a wedged start() must not latch
    // startInFlight true and brick the mic button (the finally clears it).
    // `capture` is intentionally NOT assigned until AFTER this resolves: a stop
    // tapped during start() then finds no live capture, routes through the
    // stopRequested path, and is honored below instead of detaching a
    // half-started recording and leaking its (not-yet-wired) timer/listener.
    await withTimeout(
      active.start(),
      CAPTURE_START_TIMEOUT_MS,
      'Could not start recording. Please try again.'
    );

    // If stop was tapped while we were still starting up, honor it now instead of
    // going live: tear down the just-started capture and report stopped.
    if (stopRequested) {
      stopRequested = false;
      active.stop().catch(() => { /* best effort */ });
      resetRecorderState();
      await restoreAudioSession();
      safeNotify(onStateChange, { isRecording: false, isTranscribing: false, partialTranscript: '' });
      return;
    }

    // Commit: claim the capture and wire the timer + AppState listener as one
    // synchronous block (no await between), so there's no window where the
    // recording is live but its lifecycle hooks aren't installed. Stash the
    // prompt attribution now so stop/auto-stop can copy it onto the job.
    capture = active;
    activePromptId = promptId;
    activeSubject = subject;
    activeOwnerUid = ownerAtStart;
    if (pendingFocusInterrupt !== null) {
      // A stop-worthy focus event fired while start() was still resolving.
      const type = pendingFocusInterrupt;
      pendingFocusInterrupt = null;
      addAppBreadcrumb('recording', 'Recording interrupted by audio focus loss', { type });
      void triggerAutoStop('interrupted', onStateChange, callbacks.onAutoStop);
    }
    holdScreenAwake();
    timer = setInterval(() => {
      trackedDuration++;
      safeNotify(onStateChange, { duration: trackedDuration });

      const phase = classifyRecordingDuration(trackedDuration);
      if (phase === 'warning' && !warnFired) {
        warnFired = true;
        if (callbacks.onApproachingLimit) {
          try {
            callbacks.onApproachingLimit(RECORDING_MAX_DURATION_SEC - trackedDuration);
          } catch (e) {
            Sentry.captureException(e, { tags: { flow: 'approachingLimitCallback' } });
          }
        }
      } else if (phase === 'capped') {
        void triggerAutoStop('capped', onStateChange, callbacks.onAutoStop);
      }
    }, 1000);

    const autoStopGraceMs = appStateAutoStopGraceMs(Platform.OS);
    appStateSubscription = AppState.addEventListener('change', (next) => {
      const prev = appStateLast;
      appStateLast = next;
      const action = appStateAutoStopAction(
        prev,
        next,
        capture !== null,
        armedAutoStopTimer !== null,
        autoStopGraceMs,
      );
      if (action === 'cancel') {
        clearArmedAutoStop();
        addAppBreadcrumb('recording', 'Recording kept through brief pause', {
          durationSec: trackedDuration,
        });
      } else if (action === 'stop') {
        void triggerAutoStop('backgrounded', onStateChange, callbacks.onAutoStop);
      } else if (action === 'arm') {
        armedAutoStopTimer = setTimeout(() => {
          armedAutoStopTimer = null;
          // Re-check: a manual stop or a newer take may have torn this down
          // (both clear the timer, but the callback can already be queued).
          if (capture === active) {
            void triggerAutoStop('backgrounded', onStateChange, callbacks.onAutoStop);
          }
        }, autoStopGraceMs);
      }
    });

  } catch (e) {
    // Stop the capture THIS call created (not the module global) so its mic
    // stream can't leak if start() partially succeeded. Fire-and-forget: awaiting
    // a hung stop() would keep startInFlight latched true (it's cleared in
    // finally). The generation guard neutralizes any late finalize.
    if (active) active.stop().catch(() => { /* best effort */ });
    Sentry.captureException(e, { tags: { flow: 'startRecording' } });
    // Only reset shared state + UI if this recording is still the current one —
    // a newer recording (or its in-flight start) must not be clobbered.
    if (myGen === recordingGeneration) {
      resetRecorderState();
      // If the session was switched into record mode before the failure, restore
      // it so playback isn't stuck in "recording allowed" mode.
      await restoreAudioSession();
      // Clear the recording flags too — the reset onStateChange already set
      // isRecording:true, so error-only here would leave the UI stuck recording.
      safeNotify(onStateChange, {
        error: normalizeRecordingError(e, 'Failed to start recording'),
        isRecording: false,
        isTranscribing: false,
      });
    }
  } finally {
    startInFlight = false;
  }
}

export async function stopRecording(
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<RecordingResult | null> {
  // If an auto-stop is already finishing the recording, await it for sequencing
  // but return null — its onAutoStop already persisted via the hook layer.
  if (autoStopInFlight) {
    try {
      await autoStopInFlight;
    } catch {
      // already logged in finalizeRecording's catch
    }
    return null;
  }

  const detached = detachRunningCapture();
  if (!detached) {
    if (startInFlight) {
      // A start is mid-flight but hasn't assigned its capture yet. Don't touch the
      // shared globals it's initializing — instead flag the cancel so the in-flight
      // start tears itself down once started instead of going hot.
      stopRequested = true;
    } else if (!isProcessingStop) {
      // Don't reset while a finalize is in flight (isProcessingStop) — the
      // in-flight finalize clears state when it ends.
      resetRecorderState();
    }
    safeNotify(onStateChange, { isRecording: false });
    return null;
  }

  addAppBreadcrumb('recording', 'Recording stopped', {
    durationSec: detached.capturedDuration,
  });
  // Fast path: finalize writes the WAV + enqueues, then returns (no transcribe
  // await). The result is delivered later via the background worker's
  // onTranscribed callback, so there's no RecordingResult to return here.
  await finalizeRecording(
    detached.activeCapture,
    detached.capturedDuration,
    detached.promptId,
    detached.subject,
    onStateChange,
    detached.gen,
    detached.ownerUid,
  );
  return null;
}

export function releaseWhisper(): void {
  getActiveTranscriber().release();
}
