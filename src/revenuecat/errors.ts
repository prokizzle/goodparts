export function isPurchaseUserCancelled(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'userCancelled' in error &&
    Boolean((error as { userCancelled?: boolean }).userCancelled)
  );
}

/** Extract a message string from any thrown value, including the plain objects
 *  RevenueCat rejects with (they are NOT Error instances). */
function messageOf(error: unknown): string | null {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return null;
}

/**
 * Returns true when the error is the Google Play Billing "not allowed" error
 * that occurs on non-GMS Android devices (e.g. OnePlus regional builds without
 * Google Play Services). This is an unrecoverable platform limitation, not a
 * bug, so callers should degrade gracefully without reporting to Sentry.
 *
 * RevenueCat rejects with plain objects, not Error instances, so we read the
 * message off any shape rather than gating on `instanceof Error`.
 */
export function isBillingNotAllowedError(error: unknown): boolean {
  const message = messageOf(error);
  return message !== null && message.toLowerCase().includes('not allowed to make the purchase');
}

/**
 * Returns true for RevenueCat's ConfigurationError ("There is an issue with your
 * configuration. Check the underlying error…"), thrown during bootstrap when no
 * valid products/offerings resolve — the EXPECTED state of a `__DEV__` build using
 * the test API-key fallback with no Test Store products (GOODPARTS-IOS-Y / -K).
 * Callers gate Sentry reporting on `__DEV__` so a genuine PRODUCTION
 * misconfiguration (bad key, missing live products) still surfaces.
 */
export function isRevenueCatConfigurationError(error: unknown): boolean {
  const message = messageOf(error);
  return (
    message !== null &&
    message.toLowerCase().includes('there is an issue with your configuration')
  );
}
