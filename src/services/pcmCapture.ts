import { AppState, Platform } from 'react-native';
import * as Sentry from '@sentry/react-native';
// @ts-ignore - @fugood/react-native-audio-pcm-stream ships types under a different module name.
import LiveAudioStream from '@fugood/react-native-audio-pcm-stream';
import { base64ToBytes } from './wav';
import { pcm16Level } from './recordingLevel';
import {
  PCM_SAMPLE_RATE,
  PCM_INIT_FAILED_MESSAGE,
  pcmCaptureTuning,
} from './recordingUtils';

// Android AudioSource.VOICE_RECOGNITION: a capture profile tuned for speech
// recognition (skips the telephony AGC / noise suppression that muddies whisper
// input). Ignored on iOS, which has no equivalent AudioSource selector.
const ANDROID_AUDIO_SOURCE_VOICE_RECOGNITION = 6;

/** A cut point in a capture: chunks are pushed whole, in order, and never changed. */
export interface CaptureMark {
  readonly chunkCount: number;
}

/** A live mic capture: `start()` opens the PCM stream, `stop()` closes it and
 *  returns the accumulated PCM byte chunks (ready to assemble into a WAV). */
export interface ActiveCapture {
  start: () => Promise<void>;
  /**
   * `drain: false` skips Android's post-stop drain. For a take that ends while the app is not
   * in the foreground (cut at a departure, or an Eyes-closed take with its screen off): the
   * drain's timer would not fire while Android has JS timers paused, so the save would wait for
   * the app to come back, and after a cut the drained buffer lies past it anyway (GOO-742). A
   * drain that does run ends early if the app leaves during it (GOO-747). Only the first
   * call's option counts; later calls replay its result.
   */
  stop: (options?: { drain?: boolean }) => Promise<Uint8Array[]>;
  /** Where the capture has reached; O(1). */
  mark: () => CaptureMark;
}

/** The chunks captured up to `mark`. Copies references only, never PCM bytes. */
export function chunksUpTo(chunks: readonly Uint8Array[], mark: CaptureMark): Uint8Array[] {
  return chunks.slice(0, mark.chunkCount);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wait out the drain, or until the app leaves, whichever is first; true when the whole drain
 * ran. Android pauses JS timers while the app is away, so a drain still waiting then would hold
 * the save until the app came back (GOO-747).
 */
function drainUnlessAppLeaves(ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (whole: boolean) => {
      clearTimeout(timer);
      subscription.remove();
      resolve(whole);
    };
    const timer = setTimeout(() => finish(true), ms);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') finish(false);
    });
    // Already away: a cancel during the start stops a capture no take listener watched, so
    // nothing checked the app state before this drain began.
    const now = AppState.currentState;
    if (now === 'background' || now === 'inactive') finish(false);
  });
}

// When the last capture stopped without its whole drain (a take cut at a departure, or an app
// that left during the drain). The drain also gave the native AudioRecord time to release
// before a new init(), so the next start waits out what remains of it instead; by then the app
// is in front and its timers run (GOO-742).
let undrainedStopAt = -Infinity;

/** Open a 16 kHz mono 16-bit PCM stream from the mic and buffer its chunks. */
export function createPcmCapture(onLevel: (level: number) => void): ActiveCapture {
  // Decode each base64 chunk to bytes as it arrives rather than buffering the
  // base64 strings: a 16-bit UTF-16 JS string costs ~2 bytes per base64 char
  // (~2.67 bytes per PCM byte), so decoding on arrival keeps the long-lived
  // capture buffer ~1 byte per PCM byte — meaningfully lower peak memory for a
  // long, unattended recording running up to the duration cap.
  const chunks: Uint8Array[] = [];
  let sub: { remove: () => void } | null = null;
  let stopped = false;
  let stopping = false;
  // Resolves the "wait for the first buffer" promise in start() early when stop()
  // is called during startup, so a cancel doesn't have to wait for real audio (or
  // CAPTURE_START_TIMEOUT_MS) before start() returns control to the caller.
  let resolveStartWait: (() => void) | null = null;
  // Cached so a second stop() call (the caller's own post-cancel teardown, on top
  // of the cancel-triggered one below) replays the same result instead of issuing
  // a second native stop — stop() must stay idempotent per capture instance.
  let stopPromise: Promise<Uint8Array[]> | null = null;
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
      const settle = undrainedStopAt + tuning.stopDrainMs - Date.now();
      if (settle > 0) await sleep(settle);
      if (stopping) return;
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
      // A timed-out init can settle after teardown; never reopen that orphan stream.
      if (stopping) return;
      // Native start() is void. The first retained buffer proves the stream is open,
      // including Android's two discarded startup buffers. Keep it in the WAV.
      await new Promise<void>((resolve) => {
        resolveStartWait = resolve;
        sub = LiveAudioStream.on('data', (chunk: string) => {
          if (stopped) return;
          const bytes = base64ToBytes(chunk);
          chunks.push(bytes);
          onLevel(pcm16Level(bytes));
          if (bytes.length > 0) resolve();
        });
        LiveAudioStream.start();
      });
      resolveStartWait = null;
    },
    mark: () => ({ chunkCount: chunks.length }),
    async stop({ drain = true } = {}) {
      if (stopPromise) return stopPromise;
      stopPromise = (async () => {
        stopping = true;
        // Unblock a start() still awaiting the first buffer immediately, so a
        // cancel during startup doesn't wait for real audio (or the 15s startup
        // timeout) before the native stream below actually closes.
        if (resolveStartWait) {
          resolveStartWait();
          resolveStartWait = null;
        }
        // Set `stopped` only AFTER stop() resolves: the native stream can flush a
        // final buffered chunk during the stop await, and dropping it would clip
        // the last fraction of a second of audio. Removing the listener below then
        // guarantees no further pushes regardless of the flag.
        const stopAt = Date.now();
        try {
          await LiveAudioStream.stop();
        } catch (e) {
          Sentry.captureException(e, { tags: { flow: 'pcmStreamStop' } });
        }
        // Android's stop() resolves before the recording thread has returned from
        // its blocking read; that read's buffer is emitted afterwards, and the
        // thread's finally releases the AudioRecord. Keep listening long enough to
        // catch the buffer and to let the release run before a new take can init().
        // Not until the next chunk: native stop() only sets a flag, so a buffer read
        // before it can still land after this await, ahead of the last one.
        if (tuning.stopDrainMs > 0) {
          const whole = drain && await drainUnlessAppLeaves(tuning.stopDrainMs);
          if (!whole) undrainedStopAt = stopAt;
        }
        stopped = true;
        if (sub) {
          try { sub.remove(); } catch { /* best effort */ }
          sub = null;
        }
        return chunks;
      })();
      return stopPromise;
    },
  };
}
