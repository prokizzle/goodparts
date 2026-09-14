import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import AppLockScreen from '../../../../app/settings/app-lock';
import { Colors } from '../../../design-tokens/colors';
import { getAppLock, setAppLockEnabled } from '../../../services/appLockPreferences';
import { enableAppLockWithBiometrics } from '../../../services/biometricAppLock';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../../services/appLockPreferences', () => ({
  getAppLock: jest.fn(),
  setAppLockEnabled: jest.fn(),
}));
jest.mock('../../../services/biometricAppLock', () => ({
  enableAppLockWithBiometrics: jest.fn(),
  APP_LOCK_UNAVAILABLE_MESSAGE: 'Unavailable',
  appLockSubtitle: () => 'Face ID',
}));

const mockGet = getAppLock as jest.Mock;
const mockSet = setAppLockEnabled as jest.Mock;
const mockEnable = enableAppLockWithBiometrics as jest.Mock;

const lockSwitch = () => screen.getByLabelText('Require unlock');

beforeEach(() => jest.clearAllMocks());

describe('AppLockScreen', () => {
  it('uses the switchThumb token', async () => {
    mockGet.mockResolvedValue({ enabled: false });
    await render(<AppLockScreen />);
    // The host component receives thumbColor as thumbTintColor.
    expect(lockSwitch().props.thumbTintColor).toBe(Colors.switchThumb);
  });

  it('keeps the switch on and explains inline when turning it off fails', async () => {
    mockGet.mockResolvedValue({ enabled: true });
    mockSet.mockRejectedValue(new Error('write failed'));
    await render(<AppLockScreen />);
    await waitFor(() => expect(lockSwitch().props.value).toBe(true));

    await fireEvent(lockSwitch(), 'valueChange', false);

    await waitFor(() => expect(screen.getByText(/Couldn’t change app lock/)).toBeTruthy());
    expect(lockSwitch().props.value).toBe(true);
  });

  it('leaves the switch off with an inline error when enabling throws', async () => {
    mockGet.mockResolvedValue({ enabled: false });
    mockEnable.mockRejectedValue(new Error('biometrics crashed'));
    await render(<AppLockScreen />);

    await fireEvent(lockSwitch(), 'valueChange', true);

    await waitFor(() => expect(screen.getByText(/Couldn’t change app lock/)).toBeTruthy());
    expect(lockSwitch().props.value).toBe(false);
  });

  it('uses the dedicated off-track token, not the hairline', async () => {
    mockGet.mockResolvedValue({ enabled: false });
    await render(<AppLockScreen />);
    // iOS host props: trackColor.false arrives as tintColor.
    expect(lockSwitch().props.tintColor).toBe(Colors.switchTrackOff);
  });

  it('explains inline when enabling reports an error result instead of throwing', async () => {
    mockGet.mockResolvedValue({ enabled: false });
    mockEnable.mockResolvedValue({ ok: false, reason: 'error', error: new Error('keychain') });
    await render(<AppLockScreen />);

    await fireEvent(lockSwitch(), 'valueChange', true);

    await waitFor(() => expect(screen.getByText(/Couldn’t change app lock/)).toBeTruthy());
    expect(lockSwitch().props.value).toBe(false);
  });

  it('says nothing when the user declines the prompt', async () => {
    mockGet.mockResolvedValue({ enabled: false });
    mockEnable.mockResolvedValue({ ok: false, reason: 'declined' });
    await render(<AppLockScreen />);

    await fireEvent(lockSwitch(), 'valueChange', true);

    await waitFor(() => expect(mockEnable).toHaveBeenCalled());
    expect(screen.queryByText(/Couldn’t change app lock/)).toBeNull();
    expect(lockSwitch().props.value).toBe(false);
  });

  it('reports a failed load', async () => {
    mockGet.mockRejectedValue(new Error('read failed'));
    await render(<AppLockScreen />);
    await waitFor(() => expect(screen.getByText(/Couldn’t read your app lock setting/)).toBeTruthy());
  });
});
