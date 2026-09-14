import React from 'react';
import { Linking } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { AudioModule } from 'expo-audio';

import { MIC_PERMISSION_DENIED, MIC_PERMISSION_ERROR, PermissionsGate } from '../PermissionsGate';
import { usePermissions } from '../../hooks/usePermissions';

jest.mock('expo-audio', () => ({
  AudioModule: {
    getRecordingPermissionsAsync: jest.fn(),
    requestRecordingPermissionsAsync: jest.fn(),
  },
}));
jest.mock('../../hooks/usePermissions', () => ({ usePermissions: jest.fn() }));
jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../design-tokens/typography');
  const colors = {
    background: '#f4f1ec',
    surface: '#e3ddd4',
    surfaceCard: '#fff',
    hairline: '#eee',
    accent: '#c4956a',
    accentText: '#80582f',
    textPrimary: '#222',
    textSecondary: '#555',
    textMuted: '#999',
    textOnPrimary: '#fff',
    errorText: '#a33',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});

const audio = AudioModule as unknown as {
  getRecordingPermissionsAsync: jest.Mock;
  requestRecordingPermissionsAsync: jest.Mock;
};

async function pressEnable() {
  await act(async () => {
    await fireEvent.press(screen.getByText('Enable microphone'));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  (usePermissions as jest.Mock).mockReturnValue({ allGranted: false });
});

describe('PermissionsGate', () => {
  it('renders nothing and reports once everything is granted', async () => {
    (usePermissions as jest.Mock).mockReturnValue({ allGranted: true });
    const onAllGranted = jest.fn();
    await render(<PermissionsGate onAllGranted={onAllGranted} />);
    expect(screen.toJSON()).toBeNull();
    expect(onAllGranted).toHaveBeenCalled();
  });

  it('requests the microphone when it can still ask', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: true });
    await render(<PermissionsGate />);
    await pressEnable();
    expect(audio.requestRecordingPermissionsAsync).toHaveBeenCalled();
    expect(screen.queryByText(MIC_PERMISSION_ERROR)).toBeNull();
  });

  it('explains a declined prompt and leaves the button retryable', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    await render(<PermissionsGate />);
    await pressEnable();
    expect(screen.getByText(MIC_PERMISSION_DENIED)).toBeTruthy();
    expect(screen.queryByText(MIC_PERMISSION_ERROR)).toBeNull();

    // A second press clears the message and asks again.
    audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: true });
    await pressEnable();
    expect(audio.requestRecordingPermissionsAsync).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(MIC_PERMISSION_DENIED)).toBeNull();
  });

  it('sends the user to Settings once the OS will not ask again', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    const settingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<PermissionsGate />);
    await pressEnable();
    expect(settingsSpy).toHaveBeenCalled();
    expect(audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
    settingsSpy.mockRestore();
  });

  it('shows a failed request inline under the button, and re-enables it', async () => {
    audio.getRecordingPermissionsAsync.mockRejectedValue(new Error('native module missing'));
    await render(<PermissionsGate />);
    await pressEnable();
    expect(screen.getByText(MIC_PERMISSION_ERROR)).toBeTruthy();
    expect(screen.getByText('Enable microphone')).toBeTruthy();
  });
});
