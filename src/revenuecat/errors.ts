export function isPurchaseUserCancelled(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'userCancelled' in error &&
    Boolean((error as { userCancelled?: boolean }).userCancelled)
  );
}

/** Extract a message string from any thrown value. Native rejections arrive as `Error`
 *  (see `describeRevenueCatError`), but strings and plain objects are read too. */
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function stringField(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** A string field, or a numeric one as its string (native error codes arrive as either). */
function codeField(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === 'number' ? String(value) : stringField(record, key);
}

/** The camelCase readable code, then the deprecated snake-case copy. */
function readableCodeOf(record: Record<string, unknown> | null): string | null {
  return stringField(record, 'readableErrorCode') ?? stringField(record, 'readable_error_code');
}

/** The error an iOS PurchasesError wraps, as React Native hands it to JS. */
export interface RevenueCatUnderlyingError {
  /** The wrapped error's code as a string: a PURCHASES_ERROR_CODE for a RevenueCat error. */
  code: string | null;
  readableErrorCode: string | null;
  /** "RevenueCat.ErrorCode" for a RevenueCat error; "NSURLErrorDomain", "SKErrorDomain" and so on otherwise. */
  domain: string | null;
  /** The wrapped error's own description, not the bridge's "underlying error" placeholder. */
  message: string | null;
}

/** The parts of a RevenueCat PurchasesError that say why a call failed. */
export interface RevenueCatErrorDetails {
  /** PURCHASES_ERROR_CODE as a numeric string ("23" is CONFIGURATION_ERROR). */
  code: string | null;
  readableErrorCode: string | null;
  underlyingErrorMessage: string | null;
  message: string | null;
  /** The wrapped error, when iOS sent one; always null on Android, which sends only its text. */
  underlying: RevenueCatUnderlyingError | null;
}

function describeUnderlying(userInfo: Record<string, unknown> | null): RevenueCatUnderlyingError | null {
  const nested = asRecord(userInfo?.NSUnderlyingError);
  if (!nested) return null;
  const nestedInfo = asRecord(nested.userInfo);
  const underlying = {
    code: codeField(nested, 'code'),
    readableErrorCode: readableCodeOf(nestedInfo),
    domain: stringField(nested, 'domain'),
    message: stringField(nestedInfo, 'NSLocalizedDescription'),
  };
  return Object.values(underlying).some((value) => value !== null) ? underlying : null;
}

/**
 * Reads the PurchasesError fields off a react-native-purchases rejection.
 *
 * Both platforms reject with a real `Error` carrying `code` (the numeric
 * PURCHASES_ERROR_CODE as a string) and `userInfo`: React Native's TurboModule
 * layer copies the native rejection map onto the Error (RCTTurboModule.mm,
 * JavaTurboModule.cpp). What `userInfo` holds differs:
 *
 * - iOS: RNPurchases.m rejects with the NSError itself, so `userInfo` is that
 *   NSError's userInfo. It carries `readableErrorCode` and `readable_error_code`,
 *   and any wrapped error as `NSUnderlyingError`: a nested map of `code`, `domain`,
 *   its own `userInfo`, and a `message` that is only the bridge's literal
 *   "underlying error". There is no `underlyingErrorMessage`, so that text comes
 *   from the nested error's NSLocalizedDescription. purchases-ios wraps most
 *   product-fetch failures in a ConfigurationError, so the nested error is often
 *   the only place the real cause survives.
 * - Android: RNPurchasesModule.java rejects with hybrid-common's info map as
 *   `userInfo`: `readableErrorCode`, `readable_error_code` and
 *   `underlyingErrorMessage` (empty when there is none). No nested error is sent.
 *
 * Top-level fields and plain objects are read as a defensive fallback for values
 * that did not come through the native bridge; `userInfo` wins when both exist.
 */
export function describeRevenueCatError(error: unknown): RevenueCatErrorDetails {
  const record = asRecord(error);
  const userInfo = asRecord(record?.userInfo);
  const underlying = describeUnderlying(userInfo);
  return {
    code: codeField(record, 'code'),
    readableErrorCode: readableCodeOf(userInfo) ?? stringField(record, 'readableErrorCode'),
    underlyingErrorMessage:
      stringField(userInfo, 'underlyingErrorMessage') ??
      stringField(record, 'underlyingErrorMessage') ??
      underlying?.message ??
      null,
    message: messageOf(error),
    underlying,
  };
}

/**
 * Returns true when the error is the Google Play Billing "not allowed" error
 * that occurs on non-GMS Android devices (e.g. OnePlus regional builds without
 * Google Play Services). This is an unrecoverable platform limitation, not a
 * bug, so callers should degrade gracefully without reporting to Sentry.
 *
 * The message is read off any shape rather than gating on `instanceof Error`: a
 * plain-object value reached this guard in GOODPARTS-IOS-V, where the original
 * instanceof-only check always returned false.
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

/** PURCHASES_ERROR_CODE.LOG_OUT_ANONYMOUS_USER_ERROR. */
const LOG_OUT_ANONYMOUS_USER_ERROR_CODE = '22';

/**
 * Returns true when `Purchases.logOut()` refused because the SDK customer is already anonymous
 * ("LogOut was called but the current user is anonymous."). There is no identified customer to
 * clear, so the logout's goal already holds: callers treat it as a completed logout and do not
 * report it (GOO-1061, GOODPARTS-IOS-1Y).
 */
export function isLogOutAnonymousUserError(error: unknown): boolean {
  return describeRevenueCatError(error).code === LOG_OUT_ANONYMOUS_USER_ERROR_CODE;
}
