import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Sentry from '@sentry/react-native';
import {
  enableAppLockWithBiometrics,
  APP_LOCK_UNAVAILABLE_MESSAGE,
  DEFAULT_APP_LOCK_PROMPT,
  appLockRowTitle,
  appLockSubtitle,
  appLockUnavailableMessage,
} from '../biometricAppLock';
import { setAppLockEnabled } from '../appLockPreferences';
import { isPermissionPromptOpen } from '../permissionPromptState';

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(),
  isEnrolledAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

jest.mock('../appLockPreferences', () => ({
  setAppLockEnabled: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const hasHardware = LocalAuthentication.hasHardwareAsync as jest.Mock;
const isEnrolled = LocalAuthentication.isEnrolledAsync as jest.Mock;
const authenticate = LocalAuthentication.authenticateAsync as jest.Mock;
const setEnabled = setAppLockEnabled as jest.Mock;

beforeEach(() => {
  hasHardware.mockReset();
  isEnrolled.mockReset();
  authenticate.mockReset();
  setEnabled.mockReset();
  setEnabled.mockResolvedValue(undefined);
});

/**
 * The whole point of this module: nothing may report success unless the
 * preference was actually written. Onboarding paints a green "your entries are
 * private" confirmation off this result, so a false positive is a privacy
 * misrepresentation, not a cosmetic bug.
 */
/**
 * Both the onboarding row and the Settings alert render this string. They each
 * had their own wording before, which is the drift the module exists to prevent,
 * so the shared constant is the enforcement and this pins it.
 */
describe('shared copy', () => {
  it('names the device passcode, not just Face ID, so a user with no biometrics can act on it', () => {
    expect(appLockUnavailableMessage('ios')).toBe('Set up Face ID or a device passcode first.');
    expect(APP_LOCK_UNAVAILABLE_MESSAGE).toBe(appLockUnavailableMessage(Platform.OS));
  });

  // GOO-497: Android has no Face ID. The same sentence, in Android's own nouns.
  it('speaks Android on Android — fingerprint / face unlock / device PIN', () => {
    expect(appLockUnavailableMessage('android')).toBe(
      'Set up fingerprint or face unlock, or a device PIN, first.',
    );
    expect(appLockUnavailableMessage('android')).not.toMatch(/Face ID|passcode/);
  });

  it('titles and subtitles the lock per platform', () => {
    expect(appLockRowTitle('ios')).toBe('Face ID');
    expect(appLockRowTitle('android')).toBe('Biometric lock');
    expect(appLockSubtitle('ios')).toBe('Require Face ID / passcode');
    expect(appLockSubtitle('android')).toBe('Require biometrics / device PIN');
  });

  it('exposes the default prompt used when a caller supplies none', () => {
    expect(DEFAULT_APP_LOCK_PROMPT).toBe('Confirm to enable App lock');
  });
});

describe('enableAppLockWithBiometrics', () => {
  it('enables the lock when hardware, enrollment and authentication all succeed', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockResolvedValue({ success: true });

    expect(await enableAppLockWithBiometrics()).toEqual({ ok: true });
    expect(setEnabled).toHaveBeenCalledWith(true);
  });

  it('reports unavailable and does NOT enable when the device has no biometric hardware', async () => {
    hasHardware.mockResolvedValue(false);
    isEnrolled.mockResolvedValue(true);

    expect(await enableAppLockWithBiometrics()).toEqual({ ok: false, reason: 'unavailable' });
    expect(setEnabled).not.toHaveBeenCalled();
    // Never prompt on a device that cannot satisfy the prompt.
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('reports unavailable and does NOT enable when nothing is enrolled', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(false);

    expect(await enableAppLockWithBiometrics()).toEqual({ ok: false, reason: 'unavailable' });
    expect(setEnabled).not.toHaveBeenCalled();
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('reports declined and does NOT enable when the user fails or cancels the prompt', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockResolvedValue({ success: false, error: 'user_cancel' });

    expect(await enableAppLockWithBiometrics()).toEqual({ ok: false, reason: 'declined' });
    expect(setEnabled).not.toHaveBeenCalled();
  });

  /**
   * expo-local-authentication rejects rather than resolving on several real
   * device conditions, which AppLockGate.tsx:30-42 already guards against. Both
   * callers here invoke this from an unawaited onPress/onValueChange handler, so
   * a throw would surface as an unhandled rejection rather than a failed enable.
   */
  it('reports error and does NOT enable when the hardware check throws', async () => {
    hasHardware.mockRejectedValue(new Error('LocalAuthentication unavailable'));

    const result = await enableAppLockWithBiometrics();

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ reason: 'error' });
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it('reports error and does NOT enable when the enrollment check throws', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockRejectedValue(new Error('boom'));

    expect(await enableAppLockWithBiometrics()).toMatchObject({ ok: false, reason: 'error' });
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it('reports error and does NOT enable when the prompt itself throws', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockRejectedValue(new Error('prompt failed'));

    expect(await enableAppLockWithBiometrics()).toMatchObject({ ok: false, reason: 'error' });
    expect(setEnabled).not.toHaveBeenCalled();
  });

  /**
   * The one that matters most: authentication succeeded, so it is tempting to
   * report success — but the preference write is what actually locks the app. If
   * it fails, the lock is off and the caller must not paint a confirmation.
   */
  it('reports error when authentication succeeded but the preference write failed', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockResolvedValue({ success: true });
    setEnabled.mockRejectedValue(new Error('storage full'));

    expect(await enableAppLockWithBiometrics()).toMatchObject({ ok: false, reason: 'error' });
  });

  it('surfaces the underlying error rather than swallowing it', async () => {
    const cause = new Error('LocalAuthentication unavailable');
    hasHardware.mockRejectedValue(cause);

    const result = await enableAppLockWithBiometrics();

    expect(result).toEqual({ ok: false, reason: 'error', error: cause });
  });

  // GOO-1108: onboarding maps `error` to a Retry row and keeps the error to itself, so the enable
  // reports it here, once, for every caller.
  it('reports the error to Sentry, and nothing for an answer the person gave', async () => {
    const cause = new Error('prompt failed');
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockRejectedValue(cause);

    await enableAppLockWithBiometrics();
    expect(Sentry.captureException).toHaveBeenCalledWith(cause, { tags: { flow: 'appLock', step: 'enable' } });

    (Sentry.captureException as jest.Mock).mockClear();
    authenticate.mockResolvedValue({ success: false, error: 'user_cancel' });
    await enableAppLockWithBiometrics();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  // GOO-1108: AppLockGate holds its relock only for the dialog, never for the write after it.
  it('counts the biometric prompt as the app\'s own dialog, and the preference write as not', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    const openDuring: boolean[] = [];
    authenticate.mockImplementation(async () => {
      openDuring.push(isPermissionPromptOpen());
      return { success: true };
    });
    setEnabled.mockImplementation(async () => {
      openDuring.push(isPermissionPromptOpen());
    });
    await enableAppLockWithBiometrics();
    expect(openDuring).toEqual([true, false]);
  });

  it('passes a caller-supplied prompt message through to the system prompt', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockResolvedValue({ success: true });

    await enableAppLockWithBiometrics('Confirm to lock GoodParts');

    expect(authenticate).toHaveBeenCalledWith({ promptMessage: 'Confirm to lock GoodParts' });
  });

  it('defaults the prompt message when the caller supplies none', async () => {
    hasHardware.mockResolvedValue(true);
    isEnrolled.mockResolvedValue(true);
    authenticate.mockResolvedValue({ success: true });

    await enableAppLockWithBiometrics();

    expect(authenticate).toHaveBeenCalledWith({ promptMessage: 'Confirm to enable App lock' });
  });
});
