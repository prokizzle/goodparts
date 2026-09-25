import { withTimeout } from './recordingAsync';
import { AppState, Platform } from 'react-native';
import { speechChunks } from '../components/journal/insightSpeechText';

/**
 * The one controller for on-device speech: insights (GOO-561) and prompt questions (GOO-739)
 * share it because they share one native engine, and a recording start waits on its stop
 * barrier. Ids are namespaced by the caller (`prompt:<key>` for a prompt).
 */
let speech: typeof import('expo-speech') | undefined;
let generation = 0;
// Android queues an utterance spoken while its TTS engine is still starting, and stop() does
// not clear that queue: a reading stopped in that window would still play once the engine
// came up, into whatever take had started by then. The voice list only resolves once the
// engine is up, so on Android the first utterance waits for it (GOO-739). iOS has no such
// queue. The bound only catches an engine that never starts; a stop never waits on it.
const ENGINE_READY_TIMEOUT_MS = 10_000;
let engineReady: Promise<boolean> | null = null;
// Each play's wait for the engine, which any stop ends at once so it never holds the barrier.
const engineWaits = new Set<() => void>();
function engineStarted(engine: typeof import('expo-speech')): Promise<boolean> {
  if (Platform.OS !== 'android') return Promise.resolve(true);
  engineReady ??= withTimeout(engine.getAvailableVoicesAsync(), ENGINE_READY_TIMEOUT_MS, 'Speech engine did not start')
    .then(() => true, () => { engineReady = null; return false; });
  return engineReady;
}
function loadSpeech(): typeof import('expo-speech') {
  speech ??= require('expo-speech') as typeof import('expo-speech');
  return speech;
}
/** Starts Android's TTS engine ahead of a likely first reading, so that tap doesn't wait for it. */
export function warmSpeechEngine(): void {
  void engineStarted(loadSpeech());
}
let activeId: string | null = null;
let pending: Promise<void> = Promise.resolve();
let backgroundListener: ReturnType<typeof AppState.addEventListener> | undefined;
const listeners = new Set<() => void>();

export const spokenInsightId = () => activeId;
export function subscribeInsightSpeech(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function setActive(id: string | null): void {
  activeId = id;
  listeners.forEach((listener) => listener());
}

/** Invalidates pending starts synchronously; callers can await the native stop barrier. */
export function stopInsightSpeech(id?: string): Promise<void> {
  if (id !== undefined && activeId !== id) return Promise.resolve();
  ++generation;
  engineWaits.forEach((abandon) => abandon());
  engineWaits.clear();
  backgroundListener?.remove();
  backgroundListener = undefined;
  setActive(null);
  const stopped = pending.then(async () => {
    if (speech) await withTimeout(speech.stop(), 4000, 'Speech stop timed out');
  });
  pending = stopped.catch(() => {});
  return stopped;
}

/**
 * `onDone` runs only when the last chunk finishes speaking, and only if this reading is still
 * the current one, the app is in front and `canPlay()` still holds. A stop, a replacement, a
 * failure, a departure or empty text never calls it.
 */
export async function playInsightSpeech(
  id: string,
  text: string,
  canPlay: () => boolean,
  onError: () => void,
  onDone?: () => void,
): Promise<void> {
  const stopped = stopInsightSpeech();
  const current = generation;
  // Check before claiming the insight. setActive() is what the Play/Stop label reads, so
  // deciding this only after the stop barrier made a start that was never going to happen
  // (recording in flight, app not foreground) flash as "playing" and install an AppState
  // listener it removed a tick later. The recheck below stays: both can change while the
  // native stop settles.
  if (AppState.currentState !== 'active' || !canPlay()) { await stopped; return; }
  setActive(id);
  backgroundListener = AppState.addEventListener('change', (state) => {
    if (state !== 'active') void stopInsightSpeech().catch(() => {});
  });
  const finish = () => {
    if (current === generation) {
      backgroundListener?.remove();
      backgroundListener = undefined;
      setActive(null);
    }
  };
  const playing = stopped.then(async () => {
    const engine = loadSpeech();
    const ready = await new Promise<boolean>((resolve) => {
      const abandon = () => resolve(false);
      engineWaits.add(abandon);
      void engineStarted(engine).then((started) => { engineWaits.delete(abandon); resolve(started); });
    });
    if (current !== generation || AppState.currentState !== 'active' || !canPlay()) {
      finish();
      return;
    }
    if (!ready) {
      finish();
      onError();
      return;
    }
    const chunks = speechChunks(text, engine.maxSpeechInputLength);
    const done = () => {
      // Still this reading, and not already ended by a native stop.
      const mine = current === generation && activeId === id;
      finish();
      if (mine && AppState.currentState === 'active' && canPlay()) onDone?.();
    };
    chunks.forEach((chunk, index) => engine.speak(chunk, {
      useApplicationAudioSession: false,
      onDone: index === chunks.length - 1 ? done : undefined,
      onStopped: finish,
      onError: () => {
        if (current === generation) {
          void stopInsightSpeech().catch(() => {});
          onError();
        }
      },
    }));
    if (chunks.length === 0) finish();
  });
  pending = playing.catch(() => {});
  try { await playing; } catch (error) {
    if (current === generation) await stopInsightSpeech().catch(() => {});
    throw error;
  }
}
