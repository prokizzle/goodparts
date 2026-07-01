import { AudioModule, setAudioModeAsync } from 'expo-audio';
import { AppState, type AppStateStatus } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
// SDK 56 split expo-file-system into a new File/Directory/Paths API + a
// legacy subpath. The download-with-progress helper we need lives in the
// legacy module; switch to the new API in a follow-up refactor.
import * as FileSystem from 'expo-file-system/legacy';
// @ts-expect-error - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';
// @ts-ignore - @fugood/react-native-audio-pcm-stream ships types under a different module name.
import LiveAudioStream from '@fugood/react-native-audio-pcm-stream';
import { base64ToBytes, buildWavBase64FromBytes } from './wav';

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

// Transcription model: stream raw PCM from the mic into an in-memory buffer while
// recording, then on stop write a single 16 kHz mono WAV and transcribe the WHOLE
// file once. This is whisper.rn's file `transcribe()` path — accurate over the
// full take (no slice-boundary drops, no VAD early-cutoff) and no live preview.
// (Realtime streaming cut recordings short + missed audio; see the design doc.)
const PCM_SAMPLE_RATE = 16000;
// Base name for the per-recording temp WAV. The active recording's generation is
// appended (`recording-<gen>.wav`) so a finalize still transcribing an earlier
// take can't collide with — or get its file deleted by — a newer recording.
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
  ) => { promise: Promise<WhisperTranscriptionResult> };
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
  /** Retained for the state shape; always '' — transcription happens on stop, not live. */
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
let appStateLast: AppStateStatus = 'active';
let autoStopInFlight: Promise<RecordingResult | null> | null = null;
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

// Bound the native/network awaits in startRecording so a stall can't leave
// startInFlight latched true forever (which would brick the mic button). The
// model download itself is NOT bounded here — it's pre-fetched by
// ModelDownloadGate/onboarding, so a slow ensureContext() at record time means
// something is wrong and the user should get a retryable error, not a hang.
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
function createPcmCapture(): ActiveCapture {
  // Decode each base64 chunk to bytes as it arrives rather than buffering the
  // base64 strings: a 16-bit UTF-16 JS string costs ~2 bytes per base64 char
  // (~2.67 bytes per PCM byte), so decoding on arrival keeps the long-lived
  // capture buffer ~1 byte per PCM byte — meaningfully lower peak memory for a
  // long, unattended recording running up to the duration cap.
  const chunks: Uint8Array[] = [];
  let sub: { remove: () => void } | null = null;
  let stopped = false;
  return {
    async start() {
      LiveAudioStream.init({
        sampleRate: PCM_SAMPLE_RATE,
        channels: 1,
        bitsPerSample: 16,
        audioSource: ANDROID_AUDIO_SOURCE_VOICE_RECOGNITION,
        bufferSize: 16 * 1024,
        wavFile: '', // we assemble the WAV ourselves in finalize
      });
      sub = LiveAudioStream.on('data', (chunk: string) => {
        if (!stopped) chunks.push(base64ToBytes(chunk));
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
      stopped = true;
      if (sub) {
        try { sub.remove(); } catch { /* best effort */ }
        sub = null;
      }
      return chunks;
    },
  };
}

function resetRecorderState(): void {
  if (timer) { clearInterval(timer); timer = null; }
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  capture = null;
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

async function finalizeRecording(
  activeCapture: ActiveCapture,
  capturedDuration: number,
  onStateChange: (state: Partial<RecordingState>) => void,
  gen: number
): Promise<RecordingResult | null> {
  // Show "transcribing" the moment the user stops — file transcription of the
  // whole take takes a few seconds on device.
  safeNotify(onStateChange, { isRecording: false, isTranscribing: true });
  // Fresh check (not a snapshot): a newer recording may claim the session during
  // the transcribe await, and a superseded finalize must touch neither its UI nor
  // its session. Keyed on audioSessionGeneration = "who holds the live session".
  const owns = () => gen === audioSessionGeneration;
  const notCaught = "Didn't catch any speech — please try again.";
  let wavUri: string | null = null;
  try {
    const chunks = await activeCapture.stop();
    if (!owns()) return null;

    const ctx = context;
    const wavBase64 = chunks.length > 0 && ctx ? buildWavBase64FromBytes(chunks, PCM_SAMPLE_RATE) : null;
    if (!ctx || !wavBase64) {
      safeNotify(onStateChange, { error: notCaught, isRecording: false, isTranscribing: false });
      return null;
    }

    await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true });
    // Generation-scoped filename: if a new recording starts while this finalize
    // is still transcribing, the two writes/deletes target different files and
    // can't clobber each other (each finalize cleans up only its own path).
    wavUri = `${whisperCacheDir()}/${RECORDING_WAV_PREFIX}-${gen}.wav`;
    await FileSystem.writeAsStringAsync(wavUri, wavBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const { promise } = ctx.transcribe(wavUri, { language: 'en' });
    const res = await promise;
    // A newer recording can claim the session during the transcribe await; a
    // superseded finalize must discard its (now stale) result rather than return
    // it for persistence, and must not touch the newer recording's UI/session.
    if (!owns()) return null;
    // extractTranscription reads whichever of whisper.rn's `result`/`text` keys
    // holds real speech and strips non-speech markers ("[BLANK_AUDIO]", "(music)")
    // — reading `result` alone can drop a valid transcript that landed in `text`.
    const transcription = extractTranscription(res);

    if (!transcription) {
      if (owns()) {
        safeNotify(onStateChange, { error: notCaught, isRecording: false, isTranscribing: false });
      }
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
    // Only surface to the user if we still own the UI — a superseded finalize
    // must not flip the newer live recording out of its recording state.
    if (owns()) {
      safeNotify(onStateChange, {
        error: normalizeRecordingError(e, 'Transcription failed'),
        isRecording: false,
        isTranscribing: false,
      });
    }
    return null;
  } finally {
    isProcessingStop = false;
    if (wavUri) {
      try { await FileSystem.deleteAsync(wavUri, { idempotent: true }); } catch { /* best effort */ }
    }
    // Emit the final isTranscribing:false + restore the audio session ONLY if this
    // recording still owns the live session. A newer recording (live or itself
    // mid-finalize) has a higher audioSessionGeneration, so this stale finalize
    // must touch neither its UI nor its session.
    if (owns()) {
      safeNotify(onStateChange, { isTranscribing: false });
      await restoreAudioSession();
    }
  }
}

function detachRunningCapture(): {
  activeCapture: ActiveCapture;
  capturedDuration: number;
  gen: number;
} | null {
  if (!capture) return null;
  const detached = { activeCapture: capture, capturedDuration: trackedDuration, gen: recordingGeneration };
  capture = null;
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
  const detached = detachRunningCapture();
  if (!detached) return;

  addAppBreadcrumb('recording', 'Recording auto-stopped', {
    durationSec: detached.capturedDuration,
    reason,
  });

  autoStopInFlight = finalizeRecording(detached.activeCapture, detached.capturedDuration, onStateChange, detached.gen)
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
  // Single-flight: bail synchronously (BEFORE the first await) if a start is
  // already running. The UI's isRecording guard can't catch a fast double-tap
  // because isRecording only flips true partway through this function; without
  // this flag a second call would orphan the first capture's mic stream and
  // leak its forever-ticking interval.
  if (startInFlight) return;
  startInFlight = true;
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

    // Model must be ready (ModelDownloadGate covers the first-run download, but
    // call defensively — returns the cached context if already initialized).
    // Init FIRST so a slow first-run init doesn't hold the global iOS audio
    // session in record mode while nothing is recording yet.
    const ctx = await withTimeout(
      ensureContext(),
      CONTEXT_READY_TIMEOUT_MS,
      'Could not start transcription. Please try again.'
    );
    // ensureContext sets the module `context` singleton used by finalize; keep a
    // local reference too so an early failure surfaces clearly.
    if (!ctx) {
      // Same terminal-state reset as the permission-denied path: this start is now
      // the UI owner and must clear any leftover isTranscribing from a superseded
      // finalize so the UI can't get stuck.
      safeNotify(onStateChange, { error: 'Could not start transcription. Please try again.', isRecording: false, isTranscribing: false });
      return;
    }

    // SDK 56 requires the global audio session to allow recording BEFORE the mic
    // stream starts — otherwise iOS throws RecordingDisabledException. The PCM
    // stream lib does not configure the AVAudioSession itself, so we keep this.
    // Claim session ownership BEFORE enabling it, so an orphan finalize that
    // resolves DURING the setAudioModeAsync(true) await sees the bumped
    // generation and skips its restore instead of flipping the session off under
    // us. Claimed only after permission + ensureContext pass, so an early bail
    // still leaves ownership with the prior recording; if the enable throws, the
    // catch restores.
    audioSessionGeneration = myGen;
    await withTimeout(
      setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }),
      AUDIO_SESSION_TIMEOUT_MS,
      'Could not start recording. Please try again.'
    );

    active = createPcmCapture();

    // Reset UI + counters BEFORE starting capture.
    trackedDuration = 0;
    warnFired = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
    appStateLast = AppState.currentState;
    safeNotify(onStateChange, { isRecording: true, isTranscribing: false, duration: 0, partialTranscript: '', error: null });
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
    // recording is live but its lifecycle hooks aren't installed.
    capture = active;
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

    appStateSubscription = AppState.addEventListener('change', (next) => {
      const prev = appStateLast;
      appStateLast = next;
      if (shouldStopRecordingOnAppState(prev, next, capture !== null)) {
        void triggerAutoStop('backgrounded', onStateChange, callbacks.onAutoStop);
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
  return finalizeRecording(detached.activeCapture, detached.capturedDuration, onStateChange, detached.gen);
}

export function releaseWhisper(): void {
  context = null;
}
