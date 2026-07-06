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
