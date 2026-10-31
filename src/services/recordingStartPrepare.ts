import { AudioModule, setAudioModeAsync } from 'expo-audio';
import { stopInsightSpeech } from './insightSpeech';
import { duringPermissionPrompt } from './permissionPromptState';
import type { Transcriber } from './transcription/types';
import { withTimeout } from './recordingAsync';

const AUDIO_SESSION_TIMEOUT_MS = 10_000;
export const PERMISSION_TIMEOUT_MS = 60_000;
const AUTO_STOP_DRAIN_TIMEOUT_MS = 30_000;
const SPEECH_STOP_MESSAGE = 'Could not stop playback. Please try again.';

export interface PrepareRecordingDeps {
  drainPendingAutoStop: () => Promise<void>;
  getActiveTranscriber: () => Transcriber;
  contextReadyTimeoutMs: number;
  claimAudioSession: (generation: number) => void;
  myGen: number;
}

export type PrepareRecordingResult =
  | { ok: true }
  | { ok: false; reason: 'permission_denied' };

/** Drain prior work, stop speech, request permission, warm transcriber, enable record mode. */
export async function prepareRecordingStart(
  deps: PrepareRecordingDeps,
): Promise<PrepareRecordingResult> {
  await deps.drainPendingAutoStop();

  // Stop speech before opening the mic, after cleaning up any older capture.
  //
  // stopInsightSpeech bounds the native stop at 4s with its own technical message, so that
  // inner rejection always won the race against this 5s one and "Speech stop timed out"
  // was what the user actually read. The outer bound stays — it is the only thing covering
  // a wedged pending chain, which the inner one does not reach — and every failure is
  // translated into the copy meant for the user.
  try {
    await withTimeout(stopInsightSpeech(), 5000, SPEECH_STOP_MESSAGE);
  } catch {
    throw new Error(SPEECH_STOP_MESSAGE);
  }

  // Bounded like the other native awaits so a wedged permission bridge can't
  // latch startInFlight true and brick the mic button (the finally clears it).
  //
  // Read before asking (goodparts-81y): on Android a request for a permission that is already
  // granted still launches GrantPermissionsActivity, which pauses MainActivity for ~90 ms, and
  // React Native reports that as `background` then `active`. AppLockGate took it for a leave and
  // prompted for biometrics on every recording start. The dialog, when it is still needed, is
  // marked open for the same reason.
  const permission = await requestMicrophoneIfNeeded();
  if (!permission.granted) {
    return { ok: false, reason: 'permission_denied' };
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
    deps.getActiveTranscriber().prepare(),
    deps.contextReadyTimeoutMs,
    'Could not start transcription. Please try again.',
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
  deps.claimAudioSession(deps.myGen);
  await withTimeout(
    setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }),
    AUDIO_SESSION_TIMEOUT_MS,
    'Could not start recording. Please try again.',
  );

  return { ok: true };
}

const PERMISSION_TIMEOUT_MESSAGE = 'Could not request microphone permission. Please try again.';

/**
 * The read and the request are bounded one at a time: `withTimeout` does not cancel what it
 * wraps, so a read that settles after its deadline must not go on to show a dialog for a start
 * that has already failed.
 */
async function requestMicrophoneIfNeeded(): Promise<{ granted: boolean }> {
  const current = await withTimeout(
    AudioModule.getRecordingPermissionsAsync(),
    PERMISSION_TIMEOUT_MS,
    PERMISSION_TIMEOUT_MESSAGE,
  );
  if (current.granted) return current;
  return withTimeout(
    duringPermissionPrompt(() => AudioModule.requestRecordingPermissionsAsync()),
    PERMISSION_TIMEOUT_MS,
    PERMISSION_TIMEOUT_MESSAGE,
  );
}

/** Bounded wait for an in-flight auto-stop finalize before enabling record mode. */
export async function drainPendingAutoStop(
  pendingAutoStop: Promise<void> | null,
): Promise<void> {
  if (!pendingAutoStop) return;
  try {
    await withTimeout(pendingAutoStop, AUTO_STOP_DRAIN_TIMEOUT_MS, 'auto-stop drain timed out');
  } catch {
    /* orphan slow or failed — proceed; generation guard neutralizes it */
  }
}
