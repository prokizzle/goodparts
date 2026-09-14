import React from 'react';
import { Text } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';

import { AppLockGate } from '../AppLockGate';

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(),
  isEnrolledAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

jest.mock('../../services/appLockPreferences', () => ({
  getAppLock: jest.fn(() => Promise.resolve({ enabled: true })),
}));

jest.mock('../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual<typeof import('../../design-tokens/colors')>(
    '../../design-tokens/colors',
  );
  const { makeTypography } = jest.requireActual<typeof import('../../design-tokens/typography')>(
    '../../design-tokens/typography',
  );
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});

jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const auth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;
const FAILED = "Couldn't unlock. Try again.";

beforeEach(() => {
  jest.clearAllMocks();
  auth.hasHardwareAsync.mockResolvedValue(true);
  auth.isEnrolledAsync.mockResolvedValue(true);
});

async function renderLocked() {
  await render(
    <AppLockGate>
      <Text>journal</Text>
    </AppLockGate>,
  );
  await waitFor(() => expect(screen.getByText('GoodParts is locked')).toBeTruthy());
}

describe('AppLockGate', () => {
  it('unlocks on a successful prompt', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: true });
    await render(
      <AppLockGate>
        <Text>journal</Text>
      </AppLockGate>,
    );
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
  });

  it('says the prompt was cancelled, next to Unlock, instead of showing nothing', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(/Unlock was cancelled/)).toBeTruthy());
  });

  it('shows a failure message when authentication fails', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'authentication_failed' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(FAILED)).toBeTruthy());
  });

  it('shows a failure message when the prompt throws', async () => {
    auth.authenticateAsync.mockRejectedValue(new Error('boom'));
    await renderLocked();
    await waitFor(() => expect(screen.getByText(FAILED)).toBeTruthy());
  });

  it('clears the message as soon as the user retries', async () => {
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'authentication_failed' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(FAILED)).toBeTruthy());

    // Hold the retry prompt open so the clear-on-start is observed before it settles.
    // RNTL v14's press awaits the handler, so it is resolved before the press is awaited.
    let settle: (v: { success: boolean }) => void = () => {};
    auth.authenticateAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        settle = resolve;
      }) as never,
    );
    const pressed = fireEvent.press(screen.getByRole('button'));
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
    settle({ success: true });
    await pressed;
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
  });
});
