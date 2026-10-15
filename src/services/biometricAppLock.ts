import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Sentry from '@sentry/react-native';
import { setAppLockEnabled } from './appLockPreferences';
import { duringPermissionPrompt } from './permissionPromptState';

/**
 * Why this is a service and not a handler inside a screen:
 *
 * The biometric enable flow originally lived only in `app/settings/app-lock.tsx`.
 * Onboarding's "Face ID — Keep your entries private" row had nothing to call, so
 * it set `ok = true` unconditionally and painted the same green confirmation the
 * other two rows earn by actually requesting a permission. The user was told
 * their journal was locked; nothing was locked.
 *
 * Both callers now share this, so the confirmation a screen paints and the
 * preference that gates unlocking can no longer drift apart.
 */

export const DEFAULT_APP_LOCK_PROMPT = 'Confirm to enable App lock';

/**
 * Shown by both callers when the result is `unavailable`. Lives here for the same
 * reason the flow does: onboarding and Settings each had their own wording, which
 * is the drift this module exists to prevent. "device passcode" rather than
 * "passcode" because iOS will accept the device passcode as a fallback when Face
 * ID is unavailable, and a user with no biometrics enrolled can still act on it.
 */
export function appLockUnavailableMessage(os: string): string {
  // Android has no Face ID and no "passcode": the same sentence in its own nouns
  // (GOO-497). "fingerprint or face unlock" is what Android's own settings call them.
  if (os === 'android') return 'Set up fingerprint or face unlock, or a device PIN, first.';
  return 'Set up Face ID or a device passcode first.';
}

export const APP_LOCK_UNAVAILABLE_MESSAGE = appLockUnavailableMessage(Platform.OS);

/** The onboarding permission row's title for the lock. */
export function appLockRowTitle(os: string): string {
  return os === 'android' ? 'Biometric lock' : 'Face ID';
}

/** The Settings → App lock screen subtitle. */
export function appLockSubtitle(os: string): string {
  return os === 'android' ? 'Require biometrics / device PIN' : 'Require Face ID / passcode';
}

export type BiometricAppLockResult =
  | { ok: true }
  | {
      ok: false;
      /**
       * `unavailable` — no biometric hardware, or nothing enrolled. Distinct from
       * `declined` because a caller should explain this rather than let it read as
       * a refusal; the user did nothing wrong and retrying will not help.
       *
       * `error` — expo-local-authentication or the preference write threw. Kept
       * separate from `declined` so a caller can report it instead of treating a
       * device fault as a decision the user made.
       */
      reason: 'unavailable' | 'declined' | 'error';
      /** Present only for `error`, so the failure is surfaced rather than swallowed. */
      error?: unknown;
    };

/**
 * Enables app lock only after the device proves it can enforce it AND the user
 * authenticates. Returns `{ ok: true }` exactly when the preference was written.
 *
 * Never throws. Both callers invoke this from an unawaited `onPress` /
 * `onValueChange` handler, so a rejection would surface as an unhandled promise
 * rejection rather than a failed enable — and AppLockGate's `authenticate` already
 * demonstrates that these calls reject on real device conditions.
 *
 * Note the write is inside the guarded region deliberately: authentication
 * succeeding is not the same as the lock being on, and a failed write must not
 * be reported as success.
 */
export async function enableAppLockWithBiometrics(
  promptMessage: string = DEFAULT_APP_LOCK_PROMPT,
): Promise<BiometricAppLockResult> {
  try {
    const available =
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync());
    if (!available) return { ok: false, reason: 'unavailable' };

    // The prompt alone, not the write after it: AppLockGate holds its relock only for the dialog.
    const result = await duringPermissionPrompt(() => LocalAuthentication.authenticateAsync({ promptMessage }));
    if (!result.success) return { ok: false, reason: 'declined' };

    await setAppLockEnabled(true);
    return { ok: true };
  } catch (error: unknown) {
    // Reported here once for both callers: onboarding shows a Retry row and keeps the error (GOO-1108).
    Sentry.captureException(error, { tags: { flow: 'appLock', step: 'enable' } });
    return { ok: false, reason: 'error', error };
  }
}
