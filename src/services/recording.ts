import { AudioModule, setAudioModeAsync, RecordingPresets } from 'expo-audio';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
// SDK 56 split expo-file-system into a new File/Directory/Paths API + a
// legacy subpath. The download-with-progress helper we need lives in the
// legacy module; switch to the new API in a follow-up refactor.
import * as FileSystem from 'expo-file-system/legacy';
// @ts-ignore - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';

// Lazy-downloaded on first transcription so the IPA stays slim. The
// model is ~488MB; bundling it would push the install over the cellular
// download limit and bloat App Store listings. After first download we
// cache it in the app's document directory and reuse forever.
const WHISPER_MODEL_FILENAME = 'ggml-small.en.bin';
const WHISPER_MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL_FILENAME}`;
const WHISPER_MODEL_BYTES = 487601967;
const WHISPER_DOWNLOAD_STATE = 'download-state.json';

type WhisperDownloadPauseState = {
  url: string;
  fileUri: string;
  resumeData?: string;
};

let context: any = null;
let contextInFlight: Promise<any> | null = null;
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
): Promise<any> {
  if (context) return context;
  if (contextInFlight) return contextInFlight;

  contextInFlight = (async () => {
    try {
      const filePath = await ensureModelDownloaded(onDownloadProgress);
      const ctx = await initWhisper({ model: WHISPER_MODEL_FILENAME, filePath });
      context = ctx;
      return ctx;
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
  duration: number;
  transcription: string;
  error: string | null;
}

let recorder: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let trackedDuration = 0;
let isProcessingStop = false;

function resetRecorderState(): void {
  if (timer) { clearInterval(timer); timer = null; }
  recorder = null;
  isProcessingStop = false;
  trackedDuration = 0;
}

export async function startRecording(
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<void> {
  // If a previous recorder is still alive (crashed / stopped unexpectedly),
  // clean it up so we can start fresh.
  if (recorder) {
    try { recorder.stop(); } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'recordingTeardown' } });
    }
    recorder = null;
  }

  if (isProcessingStop) {
    // stopRecording crashed before its finally block could clear this flag.
    isProcessingStop = false;
  }

  try {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      onStateChange({ error: 'Microphone permission denied' });
      return;
    }

    // Expo SDK 56 AudioRecorder manages its own audio session — calling
    // setAudioModeAsync before the recorder races with native setup and
    // causes the recording to stop immediately on real devices.
    recorder = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
    await recorder.prepareToRecordAsync();
    recorder.record();
    trackedDuration = 0;
    if (timer) { clearInterval(timer); timer = null; }
    onStateChange({ isRecording: true, duration: 0, error: null });
    addAppBreadcrumb('recording', 'Recording started');
    timer = setInterval(() => {
      trackedDuration++;
      try {
        onStateChange({ duration: trackedDuration });
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'recordingTimer' } });
      }
    }, 1000);
  } catch (e: any) {
    resetRecorderState();
    Sentry.captureException(e, { tags: { flow: 'startRecording' } });
    onStateChange({ error: e.message || 'Failed to start recording' });
  }
}

export async function stopRecording(
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<{ transcription: string; duration: number } | null> {
  if (!recorder) {
    resetRecorderState();
    onStateChange({ isRecording: false });
    return null;
  }

  const activeRecorder = recorder;
  const capturedDuration = trackedDuration;
  recorder = null;
  isProcessingStop = true;
  if (timer) { clearInterval(timer); timer = null; }
  addAppBreadcrumb('recording', 'Recording stopped', { durationSec: capturedDuration });

  try {
    await activeRecorder.stop();
    const uri = activeRecorder.uri;

    if (!uri) throw new Error('No recording URI');

    onStateChange({ isRecording: false });

    const ctx = await ensureContext();
    const result = await ctx.transcribe(uri, { language: 'en' });

    const text = result?.result || result?.text || '';
    return { transcription: text.trim(), duration: capturedDuration };
  } catch (e: any) {
    Sentry.captureException(e, { tags: { flow: 'stopRecording' } });
    onStateChange({ error: e.message || 'Transcription failed', isRecording: false });
    return null;
  } finally {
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

export function releaseWhisper(): void {
  context = null;
}
