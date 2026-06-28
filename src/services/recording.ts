import { AudioModule, setAudioModeAsync } from 'expo-audio';
import { AppState, type AppStateStatus } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
// SDK 56 split expo-file-system into a new File/Directory/Paths API + a
// legacy subpath. The download-with-progress helper we need lives in the
// legacy module; switch to the new API in a follow-up refactor.
import * as FileSystem from 'expo-file-system/legacy';
// @ts-ignore - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';
// @ts-ignore - realtime-transcription subpath resolves at runtime via the package's "./*" exports.
import { RealtimeTranscriber } from 'whisper.rn/realtime-transcription';
// @ts-ignore - adapters subpath resolves at runtime via the package's "./*" exports.
import { AudioPcmStreamAdapter } from 'whisper.rn/realtime-transcription/adapters';

import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  RECORDING_MAX_DURATION_SEC,
  classifyRecordingDuration,
  shouldStopRecordingOnAppState,
  normalizeRecordingError,
  stripNonSpeechMarkers,
} from './recordingUtils';

// Realtime transcription replaces the old "record a WAV → transcribe the file"
// path. Android's MediaRecorder can't produce the 16 kHz mono PCM WAV whisper
// needs (no PCM encoder), so we stream PCM straight from the mic into whisper
// and transcribe in ~30s slices WHILE recording — which also kills the slow
// post-stop transcription wait.
const AUDIO_SLICE_SEC = 30;

type WhisperDownloadPauseState = {
  url: string;
  fileUri: string;
  resumeData?: string;
};

// We only need to confirm initWhisper returned a real context (has transcribe);
// the realtime transcriber consumes the full whisper.rn context object directly.
interface WhisperContext {
  transcribe: (...args: unknown[]) => unknown;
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
  /** Live transcript text, updated as slices are transcribed during recording. */
  partialTranscript: string;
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

interface ActiveTranscriber {
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

interface RealtimeSliceEvent {
  // whisper.rn emits lifecycle events ('start', 'end') on the same callback as
  // 'transcribe' results — only the latter carries real slice text.
  type?: string;
  sliceIndex: number;
  data?: { result?: string };
}

let transcriber: ActiveTranscriber | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let trackedDuration = 0;
let warnFired = false;
let isProcessingStop = false;
let appStateSubscription: { remove: () => void } | null = null;
let appStateLast: AppStateStatus = 'active';
let autoStopInFlight: Promise<RecordingResult | null> | null = null;
// Per-slice transcript text keyed by sliceIndex; joined in order for the live
// and final transcript.
let liveSlices: Record<number, string> = {};

function assembleTranscript(): string {
  return Object.keys(liveSlices)
    .map(Number)
    .sort((a, b) => a - b)
    // Strip whisper's non-speech markers (e.g. "[BLANK_AUDIO]", "(music)") per
    // slice so a silence-only slice collapses to '' and drops out — otherwise a
    // silent recording saves marker text instead of the "no speech" error.
    .map((i) => stripNonSpeechMarkers(liveSlices[i] ?? ''))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resetRecorderState(): void {
  if (timer) { clearInterval(timer); timer = null; }
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  transcriber = null;
  isProcessingStop = false;
  trackedDuration = 0;
  warnFired = false;
  appStateLast = 'active';
  liveSlices = {};
  // Clear any leftover auto-stop promise. If a prior recording's
  // finalize hangs (transcription stuck), leaving this set blocks the
  // next manual `stopRecording()` from running, silently losing the
  // new recording.
  autoStopInFlight = null;
}

async function restoreAudioSession(): Promise<void> {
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

async function finalizeRecording(
  activeTranscriber: ActiveTranscriber,
  capturedDuration: number,
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<RecordingResult | null> {
  // Emit transcribing state BEFORE awaiting stop — finishing the last slice can
  // take a beat, and the UI shouldn't keep showing "RECORDING" past the tap.
  // (Usually near-instant now, since most audio was transcribed while recording.)
  onStateChange({ isRecording: false, isTranscribing: true });
  try {
    await activeTranscriber.stop();
    const transcription = assembleTranscript();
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
    const err = e as { message?: string; code?: string };
    if (__DEV__) {
      console.error('[goodparts] transcription failed:', {
        message: err?.message ?? String(e),
        code: err?.code,
        name: (e as Error)?.name,
      });
    }
    Sentry.captureException(e, { tags: { flow: 'stopRecording', code: err?.code } });
    onStateChange({
      error: normalizeRecordingError(e, 'Transcription failed'),
      isRecording: false,
      isTranscribing: false,
    });
    return null;
  } finally {
    onStateChange({ isTranscribing: false });
    isProcessingStop = false;
    liveSlices = {};
    await restoreAudioSession();
  }
}

function detachRunningTranscriber(): {
  activeTranscriber: ActiveTranscriber;
  capturedDuration: number;
} | null {
  if (!transcriber) return null;
  const detached = { activeTranscriber: transcriber, capturedDuration: trackedDuration };
  transcriber = null;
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
  const detached = detachRunningTranscriber();
  if (!detached) return;

  addAppBreadcrumb('recording', 'Recording auto-stopped', {
    durationSec: detached.capturedDuration,
    reason,
  });
  // No preemptive `error` set here: the UI gets isTranscribing: true from
  // finalizeRecording and a final hint/error from the caller's onAutoStop.

  autoStopInFlight = finalizeRecording(detached.activeTranscriber, detached.capturedDuration, onStateChange)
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
  if (transcriber) {
    try {
      await transcriber.stop();
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'recordingTeardown' } });
    }
    transcriber = null;
  }

  if (isProcessingStop) {
    // stopRecording crashed before its finally block could clear this flag.
    isProcessingStop = false;
  }
  // Clear any leftover auto-stop promise so a manual stop on the next recording
  // can't be silently swallowed by an orphan in-flight finalize.
  autoStopInFlight = null;

  try {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      onStateChange({ error: 'Microphone permission denied' });
      return;
    }

    // SDK 56 requires the global audio session to allow recording BEFORE the mic
    // stream starts — otherwise iOS throws RecordingDisabledException. The PCM
    // stream lib does not configure the AVAudioSession itself, so we keep this.
    // Reset to false on teardown so playback isn't stuck in record mode.
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });

    // Model must be ready (ModelDownloadGate covers the first-run download, but
    // call defensively — returns the cached context if already initialized).
    const ctx = await ensureContext();

    liveSlices = {};
    const active = new RealtimeTranscriber(
      { whisperContext: ctx, audioStream: new AudioPcmStreamAdapter() },
      {
        audioSliceSec: AUDIO_SLICE_SEC,
        audioMinSec: 1,
        transcribeOptions: { language: 'en' },
        promptPreviousSlices: true,
      },
      {
        onTranscribe: (event: RealtimeSliceEvent) => {
          // Ignore non-transcribe lifecycle events (e.g. 'start' fires with
          // sliceIndex -1 and no result) — otherwise they'd overwrite real
          // slice text with an empty string and drop it from the transcript.
          if (event.type && event.type !== 'transcribe') return;
          liveSlices[event.sliceIndex] = (event.data?.result ?? '').trim();
          try {
            onStateChange({ partialTranscript: assembleTranscript() });
          } catch (e) {
            Sentry.captureException(e, { tags: { flow: 'realtimeTranscribe' } });
          }
        },
        onError: (error: string) => {
          Sentry.captureException(new Error(error), { tags: { flow: 'realtimeTranscriber' } });
        },
      }
    ) as ActiveTranscriber;
    transcriber = active;

    // Reset UI + counters BEFORE starting transcription. active.start() can
    // synchronously emit the first slice's onTranscribe, and clearing
    // partialTranscript afterwards would wipe that first live text.
    trackedDuration = 0;
    warnFired = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
    appStateLast = AppState.currentState;
    onStateChange({ isRecording: true, isTranscribing: false, duration: 0, partialTranscript: '', error: null });
    addAppBreadcrumb('recording', 'Recording started');
    await active.start();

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
      if (shouldStopRecordingOnAppState(prev, next, transcriber !== null)) {
        void triggerAutoStop('backgrounded', onStateChange, callbacks.onAutoStop);
      }
    });
  } catch (e) {
    resetRecorderState();
    // If the session was switched into record mode before the failure, restore
    // it so playback isn't stuck in "recording allowed" mode.
    await restoreAudioSession();
    Sentry.captureException(e, { tags: { flow: 'startRecording' } });
    onStateChange({ error: normalizeRecordingError(e, 'Failed to start recording') });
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

  const detached = detachRunningTranscriber();
  if (!detached) {
    resetRecorderState();
    onStateChange({ isRecording: false });
    return null;
  }

  addAppBreadcrumb('recording', 'Recording stopped', {
    durationSec: detached.capturedDuration,
  });
  return finalizeRecording(detached.activeTranscriber, detached.capturedDuration, onStateChange);
}

export function releaseWhisper(): void {
  context = null;
}
