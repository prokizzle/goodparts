/**
 * Writes a stopped take's WAV chunks to an open file handle without holding the JS thread for the
 * whole take (goodparts-bs5).
 *
 * The mic emits small PCM chunks (2 KB on Android, 16 KB on iOS), and the Stop path used to write
 * them in one synchronous loop: one JSI call per chunk and no yield until the last one, so a long
 * take froze frames and input after Stop. Chunks are now joined into batches of about a megabyte,
 * one `writeBytesSync` each, with a macrotask between batches. A take that fits in one batch (about
 * 30 seconds of audio) is written in one call, without any yield. A batch is joined only when it is
 * written, after the yield before it, so the take is never copied in full.
 *
 * The yield runs only in the foreground. Android pauses JS timers when the app leaves (see
 * subscribeAppStateAutoStop), and a background auto-stop must not wait at a timer that will not
 * fire: until the job is persisted, the take lives only in memory.
 */
import { AppState } from 'react-native';
import { chunkBatches, joinChunks } from './wav';

/** About 33 seconds of 16 kHz mono 16-bit PCM per write. */
export const WAV_WRITE_BATCH_BYTES = 1024 * 1024;

export interface WavWriteHandle {
  writeBytesSync(bytes: Uint8Array): void;
}

export interface WavWriteOptions {
  readonly batchBytes?: number;
  /** Lets frames, touches and timers run between batches. */
  readonly yieldToEventLoop?: () => Promise<void>;
}

/** The part of React Native's AppState the yield reads. */
export interface WavWriteAppState {
  /** Null or undefined before the first event: not known to be foreground, so no yield. */
  readonly currentState: string | null | undefined;
  addEventListener(type: 'change', listener: (next: string) => void): { remove(): void };
}

/**
 * A macrotask while the app is in the foreground; nothing at all once it is not. A yield already
 * waiting when the app leaves is released by the change event, which still arrives when timers
 * are paused.
 */
export function yieldWhileActive(appState: WavWriteAppState = AppState): Promise<void> {
  if (appState.currentState !== 'active') return Promise.resolve();
  return new Promise((resolve) => {
    const release = () => {
      clearTimeout(timer);
      subscription.remove();
      resolve();
    };
    const subscription = appState.addEventListener('change', (next) => {
      if (next !== 'active') release();
    });
    const timer = setTimeout(release, 0);
  });
}

/** Writes every chunk, in order. Rejects with the first failed write's error; nothing after it is written. */
export async function writeWavChunks(
  handle: WavWriteHandle,
  chunks: readonly Uint8Array[],
  { batchBytes = WAV_WRITE_BATCH_BYTES, yieldToEventLoop = () => yieldWhileActive() }: WavWriteOptions = {},
): Promise<void> {
  let first = true;
  for (const group of chunkBatches(chunks, batchBytes)) {
    if (!first) await yieldToEventLoop();
    first = false;
    handle.writeBytesSync(joinChunks(group));
  }
}
