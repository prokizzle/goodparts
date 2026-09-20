import { withTimeout } from './recordingAsync';
import { AppState } from 'react-native';
import { speechChunks } from '../components/journal/insightSpeechText';

let speech: typeof import('expo-speech') | undefined;
let generation = 0;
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
  backgroundListener?.remove();
  backgroundListener = undefined;
  setActive(null);
  const stopped = pending.then(async () => {
    if (speech) await withTimeout(speech.stop(), 4000, 'Speech stop timed out');
  });
  pending = stopped.catch(() => {});
  return stopped;
}

export async function playInsightSpeech(id: string, text: string, canPlay: () => boolean, onError: () => void): Promise<void> {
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
  const playing = stopped.then(async () => {
    speech ??= require('expo-speech') as typeof import('expo-speech');
    if (current !== generation || AppState.currentState !== 'active' || !canPlay()) {
      if (current === generation) {
        backgroundListener?.remove();
        backgroundListener = undefined;
        setActive(null);
      }
      return;
    }
    const chunks = speechChunks(text, speech.maxSpeechInputLength);
    const finish = () => {
      if (current === generation) {
        backgroundListener?.remove();
        backgroundListener = undefined;
        setActive(null);
      }
    };
    chunks.forEach((chunk, index) => speech!.speak(chunk, {
      useApplicationAudioSession: false,
      onDone: index === chunks.length - 1 ? finish : undefined,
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
