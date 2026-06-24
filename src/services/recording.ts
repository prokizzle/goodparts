import {
  AudioModule,
  setAudioModeAsync,
  IOSOutputFormat,
  AudioQuality,
  type RecordingOptions,
} from 'expo-audio';
import { AppState, type AppStateStatus } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
// SDK 56 split expo-file-system into a new File/Directory/Paths API + a
// legacy subpath. The download-with-progress helper we need lives in the
// legacy module; switch to the new API in a follow-up refactor.
import * as FileSystem from 'expo-file-system/legacy';
// @ts-ignore - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';

import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  RECORDING_MAX_DURATION_SEC,
  classifyRecordingDuration,
  shouldStopRecordingOnAppState,
  normalizeRecordingError,
  extractTranscription,
  type WhisperTranscriptionResult,
} from './recordingUtils';

// whisper.rn requires a 16 kHz mono linear-PCM WAV. RecordingPresets.HIGH_QUALITY
// produces 44.1 kHz stereo m4a/AAC, which whisper rejects with "Invalid WAV file".
const WHISPER_RECORDING_OPTIONS: RecordingOptions = {
  extension: '.wav',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 256000,
  android: {
    outputFormat: 'default',
    audioEncoder: 'default',
  },
  ios: {
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.MAX,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/wav',
    bitsPerSecond: 256000,
  },
};

type WhisperDownloadPauseState = {
  url: string;
  fileUri: string;
  resumeData?: string;
};

interface WhisperContext {
  // whisper.rn's transcribe() returns a { stop, promise } wrapper, NOT a promise.
  transcribe: (
    uri: string,
    options: { language: string }
  ) => { stop: () => Promise<void>; promise: Promise<WhisperTranscriptionResult> };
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
    return state.resumeData;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'readDownloadResumeData' } });
    return undefined;
  }
}

async function writeDownloadPauseState(state: WhisperDownloadPauseState): Promise<void> {
  await FileSystem.writeAsStringAsync(downloadStatePath(), JSON.stringify(state));
}

async function clearDownloadPauseState(): Promise<void> {
  const path = downloadStatePath();
  const info = await FileSystem.getInfoAsync(path);
  if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true });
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

      await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true });
      const resumeData = await readDownloadResumeData();
      if (info.exists && info.size !== WHISPER_MODEL_BYTES && !resumeData) {
        await FileSystem.deleteAsync(cached, { idempotent: true });
      }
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
        await clearDownloadPauseState();
        emitDownloadProgress(1);
        return result.uri;
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'downloadResume' } });
        try {
          const paused = await downloadable.pauseAsync();
          if (paused.resumeData) {
            try {
              await writeDownloadPauseState(paused);
            } catch (fsError) {
              Sentry.captureException(fsError, { tags: { flow: 'downloadResumeStateWrite' } });
            }
          }
        } catch {
          // pause may fail once the native task has already ended
        }
        throw e;
      }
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
      const ctx: unknown = await initWhisper({ model: WHISPER_MODEL_FILENAME, filePath });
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
  await ensureContext(onDownloadProgress);
}

export interface RecordingState {
  isRecording: boolean;
  isTranscribing: boolean;
  duration: number;
  transcription: string;
  error: string | null;
}

export interface RecordingResult {
  transcription: string;
  duration: number;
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
  onAutoStop?: (result: RecordingResult | null, reason: 'capped' | 'backgrounded') => void;
}

let recorder: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let trackedDuration = 0;
let warnFired = false;
let isProcessingStop = false;
let appStateSubscription: { remove: () => void } | null = null;
let appStateLast: AppStateStatus = 'active';
let autoStopInFlight: Promise<RecordingResult | null> | null = null;

function resetRecorderState(): void {
  if (timer) { clearInterval(timer); timer = null; }
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  recorder = null;
  isProcessingStop = false;
  trackedDuration = 0;
  warnFired = false;
  appStateLast = 'active';
  // Clear any leftover auto-stop promise. If a prior recording's
  // finalize hangs (transcription stuck), leaving this set blocks the
  // next manual `stopRecording()` from running, silently losing the
  // new recording.
  autoStopInFlight = null;
}

async function deleteRecordingFile(uri: string | null | undefined): Promise<void> {
  if (!uri) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (e) {
    Sentry.captureException(e, {
      tags: { flow: 'deleteRecordingFile', module: 'recording' },
      level: 'warning',
    });
  }
}

async function finalizeRecording(
  activeRecorder: InstanceType<typeof AudioModule.AudioRecorder>,
  capturedDuration: number,
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<RecordingResult | null> {
  let recordingUri: string | null = null;
  // Emit transcribing state BEFORE awaiting the native stop. The
  // recorder's stop() can take a noticeable beat to flush its buffer;
  // without this the UI would keep showing "RECORDING" past the user's
  // tap.
  onStateChange({ isRecording: false, isTranscribing: true });
  try {
    await activeRecorder.stop();
    recordingUri = activeRecorder.uri ?? null;

    if (!recordingUri) {
      // Internal symptom — log the diagnostic context to Sentry but show
      // the user something they can act on. The thrown message reaches
      // the UI via normalizeRecordingError(error, 'Transcription failed').
      Sentry.captureMessage('Recording finished without a URI', {
        tags: { flow: 'stopRecording' },
        level: 'error',
      });
      throw new Error('Could not access the recording. Please try again.');
    }

    const ctx = await ensureContext();
    // transcribe() returns { stop, promise } — await the promise, not the wrapper.
    const result = await ctx.transcribe(recordingUri, { language: 'en' }).promise;
    const transcription = extractTranscription(result);
    if (!transcription) {
      // Expected (silence / mic muted) — surface a friendly message WITHOUT
      // throwing, so it isn't reported to Sentry as an error.
      onStateChange({
        error: "Didn't catch any speech — please try again.",
        isRecording: false,
        isTranscribing: false,
      });
      return null;
    }
    return { transcription, duration: capturedDuration };
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'stopRecording' } });
    onStateChange({
      error: normalizeRecordingError(e, 'Transcription failed'),
      isRecording: false,
      isTranscribing: false,
    });
    return null;
  } finally {
    await deleteRecordingFile(recordingUri);
    onStateChange({ isTranscribing: false });
    isProcessingStop = false;
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch (e) {
      Sentry.captureException(e, {
        tags: {
          module: 'recording',
          phase: 'teardown',
          operation: 'audio_mode_restore',
          flow: 'audioModeRestore',
        },
        level: 'warning',
      });
      // best-effort restore; don't mask a successful transcription
    }
  }
}

function detachRunningRecorder(): {
  activeRecorder: InstanceType<typeof AudioModule.AudioRecorder>;
  capturedDuration: number;
} | null {
  if (!recorder) return null;
  const detached = { activeRecorder: recorder, capturedDuration: trackedDuration };
  recorder = null;
  isProcessingStop = true;
  if (timer) { clearInterval(timer); timer = null; }
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  return detached;
}

async function triggerAutoStop(
  reason: 'capped' | 'backgrounded',
  onStateChange: (state: Partial<RecordingState>) => void,
  onAutoStop?: (result: RecordingResult | null, reason: 'capped' | 'backgrounded') => void
): Promise<void> {
  if (autoStopInFlight) return;
  const detached = detachRunningRecorder();
  if (!detached) return;

  addAppBreadcrumb('recording', 'Recording auto-stopped', {
    durationSec: detached.capturedDuration,
    reason,
  });
  // No preemptive `error` set here: the UI gets isTranscribing: true
  // from finalizeRecording (covers the "wrapping up" affordance) and a
  // final hint/error from the caller's onAutoStop based on whether
  // transcription succeeded. Setting error here used to leave a sticky
  // red message even on success.

  autoStopInFlight = finalizeRecording(detached.activeRecorder, detached.capturedDuration, onStateChange)
    .finally(() => {
      autoStopInFlight = null;
    });

  const result = await autoStopInFlight;
  if (onAutoStop) {
    try {
      onAutoStop(result, reason);
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'autoStopCallback' } });
    }
  }
}

export async function startRecording(
  onStateChange: (state: Partial<RecordingState>) => void,
  callbacks: StartRecordingCallbacks = {}
): Promise<void> {
  if (recorder) {
    try {
      await recorder.stop();
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'recordingTeardown' } });
    }
    recorder = null;
  }

  if (isProcessingStop) {
    // stopRecording crashed before its finally block could clear this flag.
    isProcessingStop = false;
  }
  // Clear any leftover auto-stop promise from a prior recording so a
  // manual stop on the next recording can't be silently swallowed by an
  // orphan in-flight finalize.
  autoStopInFlight = null;

  try {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      onStateChange({ error: 'Microphone permission denied' });
      return;
    }

    // SDK 56 requires the global audio session to allow recording BEFORE the
    // recorder prepares — otherwise iOS throws RecordingDisabledException
    // ("Recording not allowed on iOS"). finalizeRecording resets allowsRecording
    // to false on teardown so playback isn't stuck in record mode.
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    recorder = new AudioModule.AudioRecorder(WHISPER_RECORDING_OPTIONS);
    await recorder.prepareToRecordAsync();
    recorder.record();
    trackedDuration = 0;
    warnFired = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
    appStateLast = AppState.currentState;
    // Reset transcribing too — a prior auto-stop's transcription may
    // still be in flight, but THIS recording is fresh, so the UI should
    // not inherit the prior recording's "listening back" state.
    onStateChange({ isRecording: true, isTranscribing: false, duration: 0, error: null });
    addAppBreadcrumb('recording', 'Recording started');

    timer = setInterval(() => {
      trackedDuration++;
      try {
        onStateChange({ duration: trackedDuration });
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'recordingTimer' } });
      }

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

    appStateSubscription = AppState.addEventListener('change', (next) => {
      const prev = appStateLast;
      appStateLast = next;
      if (shouldStopRecordingOnAppState(prev, next, recorder !== null)) {
        void triggerAutoStop('backgrounded', onStateChange, callbacks.onAutoStop);
      }
    });
  } catch (e) {
    resetRecorderState();
    // If the session was switched into record mode before the failure, restore
    // it so playback isn't stuck in "recording allowed" mode.
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch {
      // best-effort restore
    }
    Sentry.captureException(e, { tags: { flow: 'startRecording' } });
    onStateChange({ error: normalizeRecordingError(e, 'Failed to start recording') });
  }
}

export async function stopRecording(
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<RecordingResult | null> {
  // If an auto-stop is already finishing the recording, await it for
  // sequencing but return null instead of re-delivering its result —
  // the auto-stop's onAutoStop callback has already persisted via the
  // hook layer. Re-returning here would double-fire persistResult and
  // briefly stomp a successful hint with a "Transcription failed"
  // error. Caller-side dedup via autoStopJustFired ref completes the
  // belt-and-suspenders.
  if (autoStopInFlight) {
    try {
      await autoStopInFlight;
    } catch {
      // already logged in finalizeRecording's catch
    }
    return null;
  }

  const detached = detachRunningRecorder();
  if (!detached) {
    resetRecorderState();
    onStateChange({ isRecording: false });
    return null;
  }

  addAppBreadcrumb('recording', 'Recording stopped', {
    durationSec: detached.capturedDuration,
  });
  return finalizeRecording(detached.activeRecorder, detached.capturedDuration, onStateChange);
}

export function releaseWhisper(): void {
  context = null;
}
