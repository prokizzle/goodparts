import * as Sentry from '@sentry/react-native';
// @ts-expect-error - whisper.rn root import is supported at runtime but not exposed in package exports.
import { initWhisper } from 'whisper.rn';
import { ensureWhisperModelDownloaded, isWhisperModelDownloaded } from './whisperModelDownload';
import { withTimeout } from './recordingAsync';
import type { Transcriber, TranscribeOptions } from './transcription/types';
import {
  extractTranscription,
  type WhisperTranscriptionResult,
} from './recordingUtils';
import { RECORDING_MAX_DURATION_SEC } from './recordingTakeLifecycle';
import { LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE } from './transcriptionRetryPolicy';

export { isWhisperModelDownloaded };

// A whisper.rn context, used for file transcription: transcribe(path) returns a
// handle whose `promise` resolves to the transcript. Typed as
// WhisperTranscriptionResult (result | text) so callers can hand the resolved
// value straight to extractTranscription() without a cast — different ggml
// builds surface the text under either key.
interface WhisperContext {
  transcribe: (
    filePath: string,
    options?: { language?: string },
  ) => {
    promise: Promise<WhisperTranscriptionResult>;
    /**
     * whisper.rn's abort handle for the in-flight transcription. Invoked when the
     * JS-side timeout fires so the NATIVE op is cancelled BEFORE the single-flight
     * drain loop re-enters whisper's one context for the next job — otherwise a
     * timed-out (but still-running) native transcribe would be re-entered, the
     * exact single-context invariant single-flight is meant to protect. Optional/
     * defensively typed: older whisper.rn builds may not expose it.
     */
    stop?: () => void | Promise<void>;
  };
  /**
   * whisper.rn's native teardown — frees the ~148MB in-memory model. Optional/
   * defensively typed: older whisper.rn builds, and this file's own test mocks,
   * may not expose it.
   */
  release?: () => Promise<void>;
}

let context: WhisperContext | null = null;
let contextInFlight: Promise<WhisperContext> | null = null;
// Tracks a fire-and-forget native teardown (releaseWhisperContext) still in
// flight, so a re-init started right after (e.g. backgrounding immediately
// followed by foregrounding) waits for the OLD native context to actually
// free before initWhisper() starts a new one — two live native whisper.rn
// contexts is not a state the single-flight design was built to survive.
let releaseInFlight: Promise<void> | null = null;
// Bound the wait on a pending native release: it should already resolve fast
// (releaseInFlight's own .catch/.finally clear it on any outcome), but a
// stuck native call must not hang ensureContext() forever — the caller
// waiting on it may be a foreground return the user is staring at.
const RELEASE_WAIT_TIMEOUT_MS = 10_000;

/**
 * Let a replacement wait briefly for the old native model to free. A timeout is reported but does
 * not block progress: releaseWhisperContext has already removed the old context from JS state.
 */
async function awaitPendingWhisperRelease(): Promise<void> {
  if (!releaseInFlight) return;
  try {
    await withTimeout(releaseInFlight, RELEASE_WAIT_TIMEOUT_MS, 'Whisper release wait timed out');
  } catch (waitError) {
    // releaseInFlight itself never rejects (its own .catch swallows the
    // native error), so the only way to land here is withTimeout's own
    // timeout rejection — always an Error. Proceed anyway: `context` was
    // already dropped by releaseWhisperContext(), so a new init is the
    // only path forward regardless of whether the OLD native teardown
    // ever actually finishes.
    Sentry.captureException(waitError as Error, {
      tags: { flow: 'ensureContext', operation: 'awaitReleaseInFlight' },
    });
  }
}

/** Complete the native half of preparation; the public wrapper owns shared context state. */
async function initializeWhisperContext(
  onDownloadProgress?: (fraction: number) => void,
): Promise<WhisperContext> {
  await awaitPendingWhisperRelease();
  const filePath = await ensureWhisperModelDownloaded(onDownloadProgress);
  // Size validation above owns corrupt-file cleanup. Native init errors are
  // opaque (including memory pressure), not evidence that validated bytes are bad.
  let ctx: unknown;
  for (let attempt = 1; ; attempt++) {
    try {
      ctx = await initWhisper({ filePath });
      break;
    } catch (initError) {
      if (attempt >= 2) throw initError;
    }
  }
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
  return ctx as WhisperContext;
}

export async function ensureContext(
  onDownloadProgress?: (fraction: number) => void
): Promise<WhisperContext> {
  if (context) return context;
  if (contextInFlight) return contextInFlight;

  contextInFlight = initializeWhisperContext(onDownloadProgress)
    .then((initializedContext) => {
      context = initializedContext;
      return initializedContext;
    })
    .finally(() => {
      contextInFlight = null;
    });

  return contextInFlight;
}

/**
 * True while a native context is being downloaded/initialized, from ANY
 * caller — this hook's own warm-up, onboarding, or Settings all funnel
 * through the same module-level ensureContext()/contextInFlight. A caller
 * deciding whether it is safe to release the context must check this rather
 * than its own local "am I preparing" flag, which only reflects calls IT made.
 */
export function isContextInitializing(): boolean {
  return contextInFlight !== null;
}

// Bound the background transcribe so a wedged native call can't latch the
// single-flight worker forever (which would freeze every later job's pending
// card). Generous — 2x the max recording length — so a legitimately slow
// on-device pass over a long take isn't killed prematurely.
const TRANSCRIBE_TIMEOUT_MS = RECORDING_MAX_DURATION_SEC * 2 * 1000;
// Bound the abort handshake after a transcribe timeout: a wedged native stop()
// must not re-latch the worker. Best-effort — once this elapses we proceed, but
// stop() has already signalled the native cancel, so re-entrancy is neutralized.
const TRANSCRIBE_STOP_TIMEOUT_MS = 10_000;

/**
 * Run one background transcription with a hard timeout, cancelling the NATIVE op
 * on timeout. whisper.rn's `transcribe` returns an abort handle ({ promise, stop
 * }); on timeout `withTimeout` rejects the JS promise but the native pass keeps
 * running, so we call `handle.stop()` to cancel it BEFORE the single-flight drain
 * loop re-enters whisper's one context for the next job. Without this, a timed-out
 * (still-running) native transcribe would be re-entered — native re-entrancy on
 * the single context, the exact invariant single-flight protects.
 *
 * `stop()` is bounded + best-effort (a wedged abort must not re-latch the worker)
 * and also fired on a native transcribe error — harmless when the op already
 * finished, and it guarantees the context is signalled free on every exit path.
 */
// Whisper transcription leaf. Body moved verbatim from the former inline
// transcribe path (ensureContext -> ctx.transcribe -> extractTranscription);
// only the signature (wavUri/opts, matching the Transcriber port) and the
// hardcoded 'en' -> opts.language changed.
async function transcribeWithWhisper(
  wavUri: string,
  opts: TranscribeOptions,
): Promise<string> {
  const ctx = await ensureContext();
  const handle = ctx.transcribe(wavUri, { language: opts.language });
  let res: WhisperTranscriptionResult;
  try {
    res = await withTimeout(handle.promise, TRANSCRIBE_TIMEOUT_MS, LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE);
  } catch (e) {
    if (typeof handle.stop === 'function') {
      try {
        await withTimeout(
          Promise.resolve(handle.stop()),
          TRANSCRIBE_STOP_TIMEOUT_MS,
          'Transcription stop timed out',
        );
      } catch (stopErr) {
        Sentry.captureException(stopErr, { tags: { flow: 'transcribeStop' } });
      }
    }
    throw e;
  }
  return extractTranscription(res);
}

export function releaseWhisperContext(): void {
  const ctx = context;
  context = null;
  if (!ctx || typeof ctx.release !== 'function') return;
  // Fire-and-forget from the caller's perspective (an app backgrounding must
  // not block on native teardown) — but ensureContext() awaits this via
  // releaseInFlight before starting a new initWhisper(), so a fast
  // background-then-foreground can't run two native contexts at once.
  try {
    const thisRelease: Promise<void> = ctx.release()
      .catch((error: unknown) => {
        Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
          tags: { flow: 'releaseWhisperContext' },
        });
      })
      .finally(() => {
        // Only clear the shared slot if it's still THIS release — a slower
        // earlier release settling after a newer one started must not null
        // out the newer one's still-pending reference out from under it.
        if (releaseInFlight === thisRelease) releaseInFlight = null;
      });
    releaseInFlight = thisRelease;
  } catch (error) {
    // Defensively typed release() — a build whose binding throws synchronously
    // instead of rejecting must not crash the caller (an AppState listener).
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
      tags: { flow: 'releaseWhisperContext', operation: 'syncThrow' },
    });
  }
}

export function createWhisperTranscriber(): Transcriber {
  return {
    id: 'whisperOnDevice',
    isReady: isWhisperModelDownloaded,
    prepare: async (onProgress) => {
      await ensureContext(onProgress);
    },
    transcribe: transcribeWithWhisper,
    release: releaseWhisperContext,
  };
}
