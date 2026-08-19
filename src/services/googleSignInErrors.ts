/**
 * What a Google sign-in failure actually was, and what to tell the user.
 *
 * Before GOO-491 every failure on Android collapsed into "Sign-in failed" with no
 * Sentry capture, so the classic misconfigurations were invisible in production:
 * DEVELOPER_ERROR (status 10 — an unregistered signing-certificate SHA-1, typically the
 * Play App Signing key rather than the upload key, or a wrong client id), Play Services
 * missing or outdated, a second sign-in while one is in progress, and a plain cancel all
 * looked the same.
 *
 * Pure: the library's `statusCodes` come from its native module, so the classifier takes
 * them as a parameter and this file imports nothing native.
 */

export type GoogleSignInFailureKind =
  | 'cancelled'
  | 'in_progress'
  | 'play_services'
  | 'developer_error'
  | 'other';

/** The subset of `@react-native-google-signin`'s `statusCodes` the classifier reads. */
export interface GoogleSignInStatusCodes {
  SIGN_IN_CANCELLED: string;
  IN_PROGRESS: string;
  PLAY_SERVICES_NOT_AVAILABLE: string;
}

/**
 * `GoogleSignInStatusCodes.DEVELOPER_ERROR` on Android. Not in the library's
 * `statusCodes`; it reaches JS as `code: "10"` and/or the name in the message.
 */
export const ANDROID_DEVELOPER_ERROR_CODE = '10';

function readCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && code.length > 0) return code;
  if (typeof code === 'number') return String(code);
  return null;
}

function readMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' ? message : '';
  }
  return '';
}

export function classifyGoogleSignInError(
  error: unknown,
  codes: GoogleSignInStatusCodes,
): GoogleSignInFailureKind {
  const code = readCode(error);
  if (code === codes.SIGN_IN_CANCELLED) return 'cancelled';
  if (code === codes.IN_PROGRESS) return 'in_progress';
  if (code === codes.PLAY_SERVICES_NOT_AVAILABLE) return 'play_services';
  if (code === ANDROID_DEVELOPER_ERROR_CODE || /DEVELOPER_ERROR/.test(readMessage(error))) {
    return 'developer_error';
  }
  return 'other';
}

/** Thrown by the Google path for every non-cancel failure, so the screen can say why. */
export class GoogleSignInError extends Error {
  readonly kind: GoogleSignInFailureKind;
  readonly code: string | null;

  constructor(kind: GoogleSignInFailureKind, cause: unknown) {
    super(`Google sign-in failed: ${kind}`, { cause });
    this.name = 'GoogleSignInError';
    this.kind = kind;
    this.code = readCode(cause);
  }
}

/** Tags for the single Sentry capture, so misconfigurations group by kind and code. */
export function googleSignInSentryTags(error: GoogleSignInError): Record<string, string> {
  return {
    flow: 'googleSignIn',
    'googleSignIn.kind': error.kind,
    'googleSignIn.code': error.code ?? 'none',
  };
}

export interface SignInFailureCopy {
  title: string;
  message: string;
}

const GENERIC: SignInFailureCopy = {
  title: 'Sign-in failed',
  message: 'We couldn’t sign you in. Please try again.',
};

/** What the sign-in screen shows; only the two actionable kinds get their own words. */
export function googleSignInFailureCopy(kind: GoogleSignInFailureKind): SignInFailureCopy {
  switch (kind) {
    case 'developer_error':
      return {
        title: 'Google sign-in isn’t set up for this build',
        message:
          'Google sign-in is not configured for this installation yet. Please try again later, or use another sign-in option.',
      };
    case 'play_services':
      return {
        title: 'Google Play services needed',
        message: 'Update Google Play services on this device, then try again.',
      };
    default:
      return GENERIC;
  }
}
