import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { OnboardingPermissions } from '../OnboardingPermissions';
import {
  OPEN_SETTINGS_LABEL,
  PERMISSION_DENIED_MESSAGE,
  PERMISSION_FAILED_MESSAGE,
  RETRY_LABEL,
} from '../permissionOutcome';
import { PERMISSION_ITEMS } from '../onboardingStepCopy';
import { trackOnboardingExited } from '../../../services/onboardingMetrics';
import { trackFunnel } from '../../../services/funnelMetrics';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const mockRequestMic = jest.fn();
jest.mock('expo-audio', () => ({
  AudioModule: { requestRecordingPermissionsAsync: () => mockRequestMic() },
}));

const mockRequestNotif = jest.fn();
jest.mock('expo-notifications', () => ({
  requestPermissionsAsync: () => mockRequestNotif(),
}));

const mockEnableAppLock = jest.fn();
jest.mock('../../../services/biometricAppLock', () => ({
  enableAppLockWithBiometrics: (prompt: string) => mockEnableAppLock(prompt),
  APP_LOCK_UNAVAILABLE_MESSAGE: 'No biometrics',
}));

const mockEnableReminders = jest.fn();
jest.mock('../../../services/reminderActivation', () => ({
  enableRemindersFromPermissionGrant: () => mockEnableReminders(),
}));

const mockSyncToken = jest.fn();
jest.mock('../../../services/notifications', () => ({
  syncPushTokenToServer: () => mockSyncToken(),
}));

jest.mock('../../../services/funnelMetrics', () => ({ trackFunnel: jest.fn(async () => true) }));

const enable = (i: number) => screen.getByLabelText(`Continue to ${PERMISSION_ITEMS[i].title}`);

beforeEach(() => {
  jest.clearAllMocks();
  mockSyncToken.mockResolvedValue(undefined);
});

describe('OnboardingPermissions feedback', () => {
  it('confirms a granted mic with an audible check', async () => {
    mockRequestMic.mockResolvedValue({ granted: true });
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(0));
    expect(await screen.findByLabelText('Enabled')).toBeTruthy();
  });

  it('tells a denied mic to open Settings, and opens it', async () => {
    mockRequestMic.mockResolvedValue({ granted: false });
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(0));
    expect(await screen.findByText(PERMISSION_DENIED_MESSAGE)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(OPEN_SETTINGS_LABEL));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('turns a failed Settings hand-off into a Retry line', async () => {
    mockRequestMic.mockResolvedValue({ granted: false });
    jest.spyOn(Linking, 'openSettings').mockRejectedValue(new Error('no settings'));
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(0));
    await fireEvent.press(await screen.findByLabelText(OPEN_SETTINGS_LABEL));
    expect(await screen.findByText(PERMISSION_FAILED_MESSAGE)).toBeTruthy();
  });

  it('catches a thrown request instead of leaving an unhandled rejection, and Retry re-asks', async () => {
    mockRequestMic.mockRejectedValueOnce(new Error('native boom')).mockResolvedValueOnce({ granted: true });
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(0));
    expect(await screen.findByText(PERMISSION_FAILED_MESSAGE)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(RETRY_LABEL));
    expect(await screen.findByLabelText('Enabled')).toBeTruthy();
    expect(mockRequestMic).toHaveBeenCalledTimes(2);
  });

  it('marks denied notifications without arming reminders', async () => {
    mockRequestNotif.mockResolvedValue({ status: 'denied' });
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(1));
    expect(await screen.findByText(PERMISSION_DENIED_MESSAGE)).toBeTruthy();
    expect(mockEnableReminders).not.toHaveBeenCalled();
  });

  it('grants notifications only once reminders are armed, and syncs the push token', async () => {
    mockRequestNotif.mockResolvedValue({ granted: true });
    mockEnableReminders.mockResolvedValue(true);
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(1));
    expect(await screen.findByLabelText('Enabled')).toBeTruthy();
    expect(mockSyncToken).toHaveBeenCalledTimes(1);
  });

  it('offers Retry when the grant lands but reminders cannot be armed', async () => {
    mockRequestNotif.mockResolvedValue({ granted: true });
    mockEnableReminders.mockResolvedValue(false);
    mockSyncToken.mockRejectedValue(new Error('offline'));
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(1));
    expect(await screen.findByText(PERMISSION_FAILED_MESSAGE)).toBeTruthy();
  });

  it('shows the unavailable copy for App lock without biometrics', async () => {
    mockEnableAppLock.mockResolvedValue({ ok: false, reason: 'unavailable' });
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(2));
    expect(await screen.findByText('No biometrics')).toBeTruthy();
  });

  it('leaves App lock actionable and silent when the user cancels biometrics', async () => {
    mockEnableAppLock.mockResolvedValue({ ok: false, reason: 'declined' });
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(2));
    await waitFor(() => expect(mockEnableAppLock).toHaveBeenCalled());
    expect(enable(2)).toBeTruthy();
    expect(screen.queryByText(PERMISSION_FAILED_MESSAGE)).toBeNull();
    expect(screen.queryByText(PERMISSION_DENIED_MESSAGE)).toBeNull();
  });

  it('advances from the CTA', async () => {
    const onNext = jest.fn();
    await render(<OnboardingPermissions onNext={onNext} />);
    const buttons = screen.getAllByRole('button');
    await fireEvent.press(buttons[buttons.length - 1]);
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

// GOO-1102 (Sentry review): on Android each system prompt pauses the activity, which arrives as an
// AppState background. While the step's own request is open, that is not counted as leaving.
describe('OnboardingPermissions and onboarding_exited', () => {
  const exited = () => (trackFunnel as jest.Mock).mock.calls.filter(([event]) => event === 'onboarding_exited');

  it.each([
    ['microphone', 0, mockRequestMic, { granted: true }],
    ['notifications', 1, mockRequestNotif, { granted: true, status: 'granted' }],
    // The biometric prompt is wrapped inside enableAppLockWithBiometrics (biometricAppLock.test.ts).
  ] as const)('counts no exit while the %s prompt is open, and counts one after', async (_name, row, request, answer) => {
    // The dialog is up while the request runs: Android sends the app to the background then.
    request.mockImplementationOnce(async () => {
      trackOnboardingExited('permissions');
      return answer;
    });
    mockEnableReminders.mockResolvedValue(true);
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(row));
    expect(exited()).toEqual([]);
    expect((trackFunnel as jest.Mock).mock.calls.some(([event]) => event === 'onboarding_permission_result')).toBe(true);
    trackOnboardingExited('permissions');
    expect(exited()).toEqual([['onboarding_exited', { at_step: 'permissions' }]]);
  });

  // GOO-1108: only the dialog counts. Arming reminders after the grant is ordinary work, so a stuck
  // schedule cannot hold App lock's relock off.
  it('counts the notification dialog as a prompt, and the reminder scheduling after it as not', async () => {
    mockRequestNotif.mockResolvedValueOnce({ granted: true, status: 'granted' });
    mockEnableReminders.mockImplementationOnce(async () => {
      trackOnboardingExited('permissions');
      return true;
    });
    await render(<OnboardingPermissions onNext={jest.fn()} />);
    await fireEvent.press(enable(1));
    expect(exited()).toEqual([['onboarding_exited', { at_step: 'permissions' }]]);
  });
});
