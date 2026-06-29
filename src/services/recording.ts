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
// Metro doesn't resolve whisper.rn's "./*" package-exports subpath (it falls back
// to legacy resolution), so use the src/ path — whisper.rn's documented fallback
// — which resolves to src/realtime-transcription/index.ts. The directive must sit
// IMMEDIATELY above the import (no intervening comment lines) to actually apply.
// @ts-expect-error - subpath has no published types under this resolution.
import { RealtimeTranscriber } from 'whisper.rn/src/realtime-transcription';
// The adapters directory has no index barrel, so import the specific adapter file
// (the realtime index does NOT re-export adapters).
// @ts-expect-error - subpath has no published types under this resolution.
import { AudioPcmStreamAdapter } from 'whisper.rn/src/realtime-transcription/adapters/AudioPcmStreamAdapter';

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
// Monotonic id for the current recording. Each recording's teardown paths
// capture this at detach time and no-op when it's stale, so a late auto-stop or
// finalize can't wipe a newer recording's slices or flip its audio session.
let recordingGeneration = 0;
// Single-flight guard for startRecording: set synchronously before the first
// await so a fast double-tap / programmatic retry can't spin up a second mic
// stream and orphan the first (which would leak its interval + native work).
let startInFlight = false;
// Last error the realtime transcriber reported for the current recording — lets
// finalize tell a genuine transcription failure apart from true silence.
let lastTranscriberError: string | null = null;
// Set when stopRecording is called while a start is still in flight (transcriber
// not yet assigned). The in-flight start honors it and tears itself down instead
// of going live, so a stop tapped right after record isn't silently swallowed.
let stopRequested = false;
// Generation that most recently put the iOS audio session into record mode. A
// finalize restores the session / wipes the shared slice buffer ONLY when its
// own generation still owns it — this is the precise "who holds the live session
// right now" signal. Keying on `transcriber === null` instead would let a stale
// finalize clobber a NEWER recording that is itself mid-finalize (also null);
// keying on `recordingGeneration` would strand the session when a newer start
// bumped the generation but bailed (e.g. permission denied) without enabling it.
let audioSessionGeneration = 0;

// Bound the native/network awaits in startRecording so a stall can't leave
// startInFlight latched true forever (which would brick the mic button). The
// model download itself is NOT bounded here — it's pre-fetched by
// ModelDownloadGate/onboarding, so a slow ensureContext() at record time means
// something is wrong and the user should get a retryable error, not a hang.
const CONTEXT_READY_TIMEOUT_MS = 60_000;
const AUDIO_SESSION_TIMEOUT_MS = 10_000;
const TRANSCRIBER_START_TIMEOUT_MS = 15_000;
// Generous — the first-ever request shows the OS permission dialog and the user
// may take a while to respond. Bounded only so a wedged native bridge can't latch
// startInFlight forever; the underlying request keeps running, so a grant still
// takes effect on the next tap.
const PERMISSION_TIMEOUT_MS = 60_000;
// How long a new start waits for an in-flight auto-stop finalize to drain before
// enabling record mode. Bounded so a hung whisper stop() can't latch the start,
// but long enough that a normal finalize completes its session restore first.
const AUTO_STOP_DRAIN_TIMEOUT_MS = 8_000;

/**
 * Reject after `ms` if `promise` hasn't settled, so a wedged native/network call
 * can't hold a guard open indefinitely. The underlying promise keeps running
 * (e.g. an in-flight model download still completes for next time).
 */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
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
  lastTranscriberError = null;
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
  activeTranscriber: ActiveTranscriber,
  capturedDuration: number,
  onStateChange: (state: Partial<RecordingState>) => void,
  gen: number
): Promise<RecordingResult | null> {
  // Emit transcribing state BEFORE awaiting stop — finishing the last slice can
  // take a beat, and the UI shouldn't keep showing "RECORDING" past the tap.
  // (Usually near-instant now, since most audio was transcribed while recording.)
  safeNotify(onStateChange, { isRecording: false, isTranscribing: true });
  // RealtimeTranscriber.stop() never throws (it routes failures to onError), so
  // a final-slice transcription failure surfaces as an empty transcript, not a
  // catch. onError records lastTranscriberError (gated on the same ownership
  // token used below), so the empty-transcript branch can tell failure from
  // silence.
  try {
    await activeTranscriber.stop();
    // We own the live session, slice buffer, AND user-facing state only if our
    // generation is still the one that last enabled record mode. A superseded
    // finalize must touch NONE of them — the newer live recording owns both the
    // shared liveSlices (reading it would misattribute its text as ours) and the
    // UI (emitting error/silence would clobber the recording in progress).
    const owns = gen === audioSessionGeneration;
    const transcription = owns ? assembleTranscript() : '';
    if (!transcription) {
      if (owns) {
        // Empty transcript: either true silence OR a swallowed transcription
        // error. Surface the right message WITHOUT throwing (not a Sentry error).
        const errored = lastTranscriberError !== null;
        safeNotify(onStateChange, {
          error: errored
            ? 'Transcription failed — please try again.'
            : "Didn't catch any speech — please try again.",
          isRecording: false,
          isTranscribing: false,
        });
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
    if (gen === audioSessionGeneration) {
      safeNotify(onStateChange, {
        error: normalizeRecordingError(e, 'Transcription failed'),
        isRecording: false,
        isTranscribing: false,
      });
    }
    return null;
  } finally {
    isProcessingStop = false;
    // Emit the final isTranscribing:false, clear the shared slice buffer, and
    // restore the audio session ONLY if this recording still owns the live
    // session (its generation last enabled record mode). A newer recording —
    // live or itself mid-finalize — has a higher audioSessionGeneration, so this
    // stale finalize must touch neither its UI, its slices, nor its session. (A
    // newer start that bumped the generation but never enabled the session, e.g.
    // permission denied, leaves audioSessionGeneration unchanged, so our
    // legitimate restore still runs.)
    if (gen === audioSessionGeneration) {
      safeNotify(onStateChange, { isTranscribing: false });
      liveSlices = {};
      lastTranscriberError = null;
      await restoreAudioSession();
    }
  }
}

function detachRunningTranscriber(): {
  activeTranscriber: ActiveTranscriber;
  capturedDuration: number;
  gen: number;
} | null {
  if (!transcriber) return null;
  const detached = { activeTranscriber: transcriber, capturedDuration: trackedDuration, gen: recordingGeneration };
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

  autoStopInFlight = finalizeRecording(detached.activeTranscriber, detached.capturedDuration, onStateChange, detached.gen)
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
  // this flag a second call would orphan the first transcriber's mic stream and
  // leak its forever-ticking interval.
  if (startInFlight) return;
  startInFlight = true;
  // New recording generation. Teardown side-effects capture this and no-op once
  // a newer recording supersedes them, so a stale finalize/auto-stop can't wipe
  // this recording's slices or flip its audio session.
  const myGen = ++recordingGeneration;
  // Captured locally so the catch tears down THIS call's transcriber, never the
  // module global (which a later recording could legitimately own).
  let active: ActiveTranscriber | null = null;

  // Clear any stale cancel request from a prior cycle so it can't abort this
  // deliberate start before honoring a genuinely new one below.
  stopRequested = false;

  try {
    if (transcriber) {
      // Fire-and-forget the prior transcriber's stop(): awaiting a hung native
      // stop() here would wedge startInFlight true and brick all future
      // recordings. The generation bump above makes its callbacks no-op, so it
      // can't corrupt this recording.
      const prev = transcriber;
      transcriber = null;
      prev.stop().catch((e) => Sentry.captureException(e, { tags: { flow: 'recordingTeardown' } }));
    }

    if (isProcessingStop) {
      // stopRecording crashed before its finally block could clear this flag.
      isProcessingStop = false;
    }
    // Let any in-flight auto-stop finalize DRAIN before we enable record mode,
    // so its restoreAudioSession() (allowsRecording:false) lands BEFORE our
    // setAudioModeAsync(true) instead of racing it and flipping the session off
    // under our live mic. Bounded: a hung whisper stop() must not latch
    // startInFlight true. If it times out, the generation guard still keeps the
    // late orphan from wiping our slices; and draining first means a subsequent
    // early bail (e.g. permission denied) leaves the session correctly off.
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
      safeNotify(onStateChange, { error: 'Microphone permission denied' });
      return;
    }

    // Model must be ready (ModelDownloadGate covers the first-run download, but
    // call defensively — returns the cached context if already initialized).
    // Init the context FIRST so a slow first-run init doesn't hold the global
    // iOS audio session in record mode (which would disrupt other playback)
    // while nothing is recording yet. Bounded so a wedged download can't latch
    // startInFlight forever (the model is pre-fetched, so this should be fast).
    const ctx = await withTimeout(
      ensureContext(),
      CONTEXT_READY_TIMEOUT_MS,
      'Could not start transcription. Please try again.'
    );

    // SDK 56 requires the global audio session to allow recording BEFORE the mic
    // stream starts — otherwise iOS throws RecordingDisabledException. The PCM
    // stream lib does not configure the AVAudioSession itself, so we keep this.
    // Enabled here, immediately before the transcriber starts. Reset to false on
    // teardown so playback isn't stuck in record mode. Bounded for the same
    // anti-latch reason as ensureContext above.
    // Claim session ownership BEFORE enabling it, so an orphan finalize that
    // resolves DURING the setAudioModeAsync(true) await (e.g. after the drain
    // above timed out on a slow stop()) sees the bumped generation and skips its
    // restore instead of flipping the session off under us. Claimed only after
    // permission + ensureContext pass, so an early bail still leaves ownership
    // with the prior recording; if the enable below throws, the catch restores.
    audioSessionGeneration = myGen;
    await withTimeout(
      setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }),
      AUDIO_SESSION_TIMEOUT_MS,
      'Could not start recording. Please try again.'
    );

    lastTranscriberError = null;
    liveSlices = {};
    active = new RealtimeTranscriber(
      { whisperContext: ctx, audioStream: new AudioPcmStreamAdapter() },
      {
        audioSliceSec: AUDIO_SLICE_SEC,
        audioMinSec: 1,
        transcribeOptions: { language: 'en' },
        promptPreviousSlices: true,
      },
      {
        onTranscribe: (event: RealtimeSliceEvent) => {
          // Honor callbacks only while THIS recording is current (generation
          // match). Keying on the generation rather than the `transcriber`
          // global is essential: detach nulls `transcriber` BEFORE finalize
          // awaits stop(), so the final slice flushes through onTranscribe with
          // `transcriber` already null — an identity check would drop it. A new
          // recording claims the session, so a superseded recording's late
          // slices are still ignored. Keyed on audioSessionGeneration (not
          // recordingGeneration) so this matches finalize's ownership exactly:
          // a re-tap bumps recordingGeneration immediately but only claims the
          // session AFTER draining our finalize, so we keep capturing until then.
          if (myGen !== audioSessionGeneration) return;
          // Ignore non-transcribe lifecycle events (e.g. 'start' fires with
          // sliceIndex -1 and no result) — otherwise they'd overwrite real
          // slice text with an empty string and drop it from the transcript.
          if (event.type && event.type !== 'transcribe') return;
          liveSlices[event.sliceIndex] = (event.data?.result ?? '').trim();
          safeNotify(onStateChange, { partialTranscript: assembleTranscript() });
        },
        onError: (error: string) => {
          // Same generation guard so errors that fire during stop() (when
          // `transcriber` is already null) are still recorded for the current
          // recording — that's how finalize tells a real transcription failure
          // from true silence. Keyed on audioSessionGeneration to match finalize
          // ownership: a final-slice error during our own stop()/finalize is
          // still captured even after a re-tap bumped recordingGeneration, while
          // a truly superseded recording's errors are ignored.
          if (myGen !== audioSessionGeneration) return;
          lastTranscriberError = error;
          Sentry.captureException(new Error(error), { tags: { flow: 'realtimeTranscriber' } });
        },
      }
    ) as ActiveTranscriber;

    // Reset UI + counters BEFORE starting transcription. active.start() can
    // synchronously emit the first slice's onTranscribe (callbacks are guarded
    // by generation, so they work even though `transcriber` isn't assigned yet),
    // and clearing partialTranscript afterwards would wipe that first live text.
    trackedDuration = 0;
    warnFired = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
    appStateLast = AppState.currentState;
    safeNotify(onStateChange, { isRecording: true, isTranscribing: false, duration: 0, partialTranscript: '', error: null });
    addAppBreadcrumb('recording', 'Recording started');
    // Bounded like the other native awaits — a wedged start() must not latch
    // startInFlight true and brick the mic button (the finally clears it).
    // `transcriber` is intentionally NOT assigned until AFTER this resolves: a
    // stop tapped during start() then finds no live transcriber, routes through
    // the stopRequested path, and is honored below instead of detaching a
    // half-started recording and leaking its (not-yet-wired) timer/listener.
    await withTimeout(
      active.start(),
      TRANSCRIBER_START_TIMEOUT_MS,
      'Could not start recording. Please try again.'
    );

    // If stop was tapped while we were still starting up, honor it now instead
    // of going live: tear down the just-started transcriber and report stopped.
    // Without this the cancel tap would be swallowed and the mic would go hot.
    if (stopRequested) {
      stopRequested = false;
      active.stop().catch(() => { /* best effort */ });
      resetRecorderState();
      await restoreAudioSession();
      safeNotify(onStateChange, { isRecording: false, isTranscribing: false, partialTranscript: '' });
      return;
    }

    // Commit: claim the transcriber and wire the timer + AppState listener as one
    // synchronous block (no await between), so there's no window where the
    // recording is live but its lifecycle hooks aren't installed.
    transcriber = active;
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
      if (shouldStopRecordingOnAppState(prev, next, transcriber !== null)) {
        void triggerAutoStop('backgrounded', onStateChange, callbacks.onAutoStop);
      }
    });
  } catch (e) {
    // Stop the transcriber THIS call created (not the module global) so its mic
    // stream / native work can't leak if start() partially succeeded. Fire-and-
    // forget: awaiting a hung stop() would keep startInFlight latched true (it's
    // cleared in finally). The generation guard neutralizes any late callbacks.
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

  const detached = detachRunningTranscriber();
  if (!detached) {
    if (startInFlight) {
      // A start is mid-flight but hasn't assigned its transcriber yet. Don't
      // touch the shared globals it's initializing — instead flag the cancel so
      // the in-flight start tears itself down once started instead of going hot.
      stopRequested = true;
    } else if (!isProcessingStop) {
      // Don't reset while a finalize is in flight (isProcessingStop) — it would
      // wipe liveSlices/lastTranscriberError mid-assembly and make that finalize
      // report empty silence. The in-flight finalize clears state when it ends.
      resetRecorderState();
    }
    safeNotify(onStateChange, { isRecording: false });
    return null;
  }

  addAppBreadcrumb('recording', 'Recording stopped', {
    durationSec: detached.capturedDuration,
  });
  return finalizeRecording(detached.activeTranscriber, detached.capturedDuration, onStateChange, detached.gen);
}

export function releaseWhisper(): void {
  context = null;
}
