import { transcribeHttpStatus } from './transcription/transcribeDiagnostics';

/**
 * Whether a failed take is worth trying again, and when.
 *
 * Every failure in the drain used to be terminal. A two-second network blip, a
 * provider 5xx and a missing file all produced the same "failed" take with the
 * same copy, and the only way out was the user pressing Retry. GOODPARTS-IOS-16
 * is the shape of it: the request never left the device, and the SAME edge
 * function answered 200 twenty-two seconds later — but the take was already dead.
 *
 * That mattered more after GOO-345 moved a failed take out of the journal feed and
 * into the app top bar, where it sits on every tab until the user acts. A blip now
 * demands a decision about work the backend would have accepted seconds later.
 *
 * Retrying is only safe because the submit is idempotent: `storageObjectKey` is
 * `${jobId}-${createdAt}`, both stamped once and persisted, so a retry re-derives
 * the identical key and the server resolves it to the entry already admitted
 * rather than creating a second one.
 */

/** What kind of failure this was, and therefore what should happen to the take. */
export type TranscriptionFailureKind =
  /** The request never landed, or the far end was briefly unable to answer. */
  | 'network'
  /** The trial or quota gate refused. Real, expected, and not ours to retry. */
  | 'gated'
  /** Anything that will fail identically next time: no speech, missing file. */
  | 'terminal';

/**
 * How many times a network-shaped failure is retried before the take is failed.
 *
 * Three is chosen against the observed failure, not as a round number: it allows
 * two waits, and the delays below size those to span the ~22 second recovery seen
 * in GOODPARTS-IOS-16. Beyond that the problem is not a blip, and a take that keeps
 * failing is better surfaced to the user than retried silently forever.
 */
export const MAX_NETWORK_ATTEMPTS = 3;

/**
 * The message whisper's own transcribe timeout throws (see `transcribeWithWhisper`).
 *
 * Defined HERE rather than inline at the throw site, and imported back by recording.ts,
 * because this exact string is the only thing separating "the local model ran too long"
 * from "the network timed out" — both contain "timed out". Two copies of it would drift
 * the moment someone reworded the user-facing half, and the classifier would silently
 * start retrying local timeouts again.
 */
export const LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE = 'Transcription timed out';

/**
 * Failures that LOOK network-shaped but are not. Checked before the network list.
 *
 * A local whisper timeout is the model taking too long on this device over this file.
 * Nothing about waiting five seconds changes either of those, so a retry just re-runs
 * an expensive job to reach the same place ~25 seconds later. The WAV is retained
 * either way, so the user's manual Retry and the relaunch sweep still get their turn.
 */
const TERMINAL_OVERRIDES = [LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE.toLowerCase()];

const NETWORK_SIGNATURES = [
  'failed to send a request', // supabase FunctionsFetchError — never left the device
  'network request failed', // react-native fetch
  'network error',
  'timed out',
  'timeout',
  'econnreset',
  'econnrefused',
  'enotfound',
  'socket hang up',
  'connection closed',
  'offline',
];

/**
 * A 5xx is the server saying "not now", which is exactly what a retry is for.
 *
 * The whole 5xx range, not the named 500-504: a CDN in front of the function
 * answers 520/522/524 for exactly this class of problem, and 507 is a capacity
 * failure that clears. Narrowing to the ones with familiar names would treat those
 * as permanent.
 *
 * Matching a bare three-digit token can in principle fire on an unrelated number
 * that happens to look like a status. That is bounded — the cost is two extra
 * attempts on something that was going to fail anyway — and far cheaper than the
 * reverse, where a real 520 kills a take the server would have accepted.
 */
function isServerSideStatus(message: string): boolean {
  return /\b(429|5\d{2})\b/.test(message) || message.includes('non-2xx');
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return `${error.name} ${error.message}`.toLowerCase();
  if (typeof error === 'string') return error.toLowerCase();
  if (error && typeof error === 'object') {
    const candidate = (error as { message?: unknown }).message;
    if (typeof candidate === 'string') return candidate.toLowerCase();
  }
  return '';
}

/**
 * Classify a drain failure.
 *
 * Defaults to `terminal`. An unrecognised failure retried three times is three
 * times the Sentry noise and three times the delay before the user is told
 * something is actually wrong — whereas an unrecognised failure treated as
 * terminal is exactly today's behaviour, which is the safe direction to be wrong
 * in while this list is still growing.
 */
export function classifyTranscriptionFailure(
  error: unknown,
  isGated: boolean,
): TranscriptionFailureKind {
  if (isGated) return 'gated';
  const status = transcribeHttpStatus(error);
  if (status !== null && (status === 429 || (status >= 500 && status <= 599))) return 'network';
  const message = messageOf(error);
  if (!message) return 'terminal';
  // Before the network list, not after: a local transcribe timeout matches "timed out"
  // and would otherwise be read as a blip.
  if (TERMINAL_OVERRIDES.some((signature) => message.includes(signature))) return 'terminal';
  if (NETWORK_SIGNATURES.some((signature) => message.includes(signature))) return 'network';
  if (isServerSideStatus(message)) return 'network';
  return 'terminal';
}

/** Whether a take that has already failed `attempts` times should go round again. */
export function shouldRetryTranscription(
  kind: TranscriptionFailureKind,
  attempts: number,
): boolean {
  if (kind !== 'network') return false;
  return attempts < MAX_NETWORK_ATTEMPTS;
}

/**
 * Backoff before the next attempt: 5s, then 20s, capped at 30s.
 *
 * Sized against the failure this exists for rather than picked as round numbers.
 * GOODPARTS-IOS-16 recovered in about 22 seconds, so the two waits that actually
 * happen before the attempts run out have to span at least that — 5 + 20 = 25s
 * does, and an earlier 2 + 8 did not. A test asserts the span, because the number
 * that matters is the total budget and it is easy to change one delay and quietly
 * lose the property.
 *
 * Still deliberately in seconds. The user is usually still holding the phone with
 * the take they just recorded on screen, so it has to feel like the entry is being
 * worked on rather than abandoned.
 */
export function retryDelayMs(attempts: number): number {
  const clamped = Math.max(1, attempts);
  return Math.min(5000 * 4 ** (clamped - 1), 30_000);
}
