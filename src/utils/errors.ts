/**
 * Error normalization helpers.
 *
 * Native modules (whisper.rn, expo-modules-core) frequently reject with plain
 * objects rather than `Error` instances. Passing those straight to
 * `Sentry.captureException` produces the useless "Object captured as exception
 * with keys: message" grouping (see GOODPARTS-IOS-W). Normalize first.
 */

/** Extract a usable message string from an arbitrary thrown value, if present. */
function messageOf(value: unknown): string | undefined {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const candidate = (value as { message?: unknown }).message;
    if (typeof candidate === 'string') return candidate;
  }
  return undefined;
}

/**
 * Coerce any thrown value into a real `Error`, preserving a string `message`
 * when the value is a non-Error object that carries one. Existing `Error`
 * instances (including subclasses) are returned untouched so their stack and
 * type survive.
 */
export function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  const message = messageOf(value);
  if (message !== undefined) return new Error(message);
  return new Error(String(value));
}

/**
 * What {@link fromPostgrestError} says when message, code, details and hint are all empty. Fixed
 * words, so one Sentry search finds every occurrence across call sites.
 */
export const EMPTY_POSTGREST_ERROR = 'empty Postgrest error';

/**
 * Coerce a Supabase `PostgrestError` (a plain object, not an `Error` instance)
 * into a real `Error` so that React Native's promise polyfill does not discard
 * the message by replacing it with the generic "No error message" string.
 *
 * The PostgrestError shape is `{ message, code, details, hint }`. All four
 * fields are embedded in the Error so Sentry receives actionable context even
 * after the plain object has been converted.
 *
 * All four can be empty: postgrest-js wraps a response body it cannot parse as
 * JSON as `{ message: body }`, so an empty body from a proxy or a dropped
 * connection arrives with nothing in it, and `new Error('')` reached Sentry as
 * "No error message" (goodparts-ao0, GOODPARTS-ANDROID-J and -K). That case
 * gets {@link EMPTY_POSTGREST_ERROR} instead, plus the HTTP status when the
 * caller passes the one supabase-js returns beside the error (0 for a thrown
 * fetch). The status is never added to an error that already says something,
 * so the `[code=...]` format every other caller matches on is unchanged.
 */
export function fromPostgrestError(
  error: {
    message: string;
    code?: string | null;
    details?: string | null;
    hint?: string | null;
  },
  status?: number | null,
): Error {
  const detail = [
    error.code && `code=${error.code}`,
    error.details && `details=${error.details}`,
    error.hint && `hint=${error.hint}`,
  ]
    .filter(Boolean)
    .join(' ');
  // The type says string, but this is the error path: a message that is not one must read as
  // blank, never throw and hide the failure it was meant to report.
  const text = typeof error.message === 'string' ? error.message : '';
  if (!detail && text.trim() === '') {
    return new Error(
      typeof status === 'number' ? `${EMPTY_POSTGREST_ERROR} [status=${status}]` : EMPTY_POSTGREST_ERROR,
    );
  }
  const message = detail ? `${text} [${detail}]` : text;
  return new Error(message);
}

/**
 * The server's own message back out of one `fromPostgrestError` rendered, for matching a rejection
 * code: `trial_exhausted [code=P0001]` becomes `trial_exhausted`.
 *
 * Anchored to the end and restricted to the four keys `fromPostgrestError` emits, so it cannot eat
 * a bracketed fragment that is genuinely part of a server message. Anything else comes back
 * unchanged, so an unrecognised message still matches nothing.
 */
export function withoutPostgrestDetail(message: string): string {
  return message.replace(/\s\[(?:code|details|hint|status)=[^\]]*\]$/, '');
}

/**
 * True when a thrown value is the known "push notifications aren't configured
 * in this environment" condition — Android builds without an FCM
 * `googleServicesFile`, where `getExpoPushTokenAsync()` always throws
 * "Default FirebaseApp is not initialized" (see GOODPARTS-IOS-M). These are an
 * expected config state, not an actionable crash, so callers downgrade them
 * from error-level Sentry noise to a warning.
 */
export function isUnsupportedPushEnvironmentError(value: unknown): boolean {
  const message = messageOf(value);
  if (message === undefined) return false;
  const m = message.toLowerCase();
  // Match ONLY the missing-FCM-config signatures — not a broad "firebase
  // messaging" substring — so a genuinely-actionable messaging failure still
  // surfaces at error level instead of being downgraded to a warning.
  return m.includes('firebaseapp is not initialized') || m.includes('googleservicesfile');
}

/**
 * True when push-token registration hits a transient HTTP or transport failure.
 * `expo-notifications` wraps non-OK responses as "Error encountered while
 * fetching Expo token, expected an OK response, received: <status> (body: ...)";
 * a 5xx there is an Expo-side outage (GOO-509). A lost connection or a request
 * timeout can instead surface from ExpoModulesCore as a generic fetch error
 * before an HTTP status exists (GOO-965–968, GOO-966). Callers downgrade these to warning-level so a passing
 * outage does not page as an app error; 4xx from the token endpoint stays at
 * error level because a client-side mistake (bad projectId, revoked credentials)
 * is actionable. The narrow transport signature avoids catching unrelated errors.
 */
export function isTransientPushTokenServiceError(value: unknown): boolean {
  const message = messageOf(value);
  if (message === undefined) return false;
  const m = message.toLowerCase();
  if (m.includes('fetch failed') && (m.includes('network connection was lost') || m.includes('timed out'))) return true;
  if (!m.includes('fetching expo token')) return false;
  return (
    m.includes('gateway timeout') ||
    m.includes('bad gateway') ||
    m.includes('service unavailable') ||
    m.includes('internal server error') ||
    // HTTP/2 responses have no reason phrase, so the wrapper's statusInfo
    // falls back to the bare numeric status: "received: 504 (body: ...)".
    /received:\s*5\d\d\b/.test(m)
  );
}

/** What a dropped connection says, from fetch on either platform, or supabase-js wrapping it. */
const TRANSPORT_MESSAGE = /network request failed|failed to fetch|fetch failed|timed out|aborted/i;

/**
 * True when the request never got a server answer: a thrown fetch TypeError, or supabase-js's
 * wrapping of one (a message and no PostgREST code). The device is offline or the connection
 * dropped, which is not a bug and must not be a Sentry event on a read that runs on every
 * foreground.
 */
export function isTransportError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return isTransportMessage(error);
}

/**
 * Narrower than {@link isTransportError}: only an error whose message is a dropped connection,
 * never a bare TypeError. For call sites whose `try` also runs local code, where a TypeError is
 * more likely a bug than the network (GOO-968).
 */
export function isTransportMessage(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || Array.isArray(error)) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && code.length > 0) return false;
  return typeof message === 'string' && TRANSPORT_MESSAGE.test(message);
}
