import React from 'react';
import { AppState, Linking, type AppStateStatus } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { AudioModule } from 'expo-audio';

import { MIC_PERMISSION_DENIED, MIC_PERMISSION_ERROR, MicrophoneAccess } from '../permissions/MicrophoneAccess';
import { RecordModal } from '../recording/RecordModal';
import { RecordHeroFooter } from '../journal/recordHero/RecordHeroFooter';
import { usePermissions } from '../../hooks/usePermissions';
import { isPermissionPromptOpen } from '../../services/permissionPromptState';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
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
    await fireEvent.press(screen.getByText('Continue'));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  audio.getRecordingPermissionsAsync.mockReset();
  audio.requestRecordingPermissionsAsync.mockReset();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  (usePermissions as jest.Mock).mockReturnValue({ allGranted: false, canAskAgain: true, refresh: jest.fn().mockResolvedValue(undefined) });
});

describe('MicrophoneAccess', () => {
  it('renders nothing and reports once everything is granted', async () => {
    (usePermissions as jest.Mock).mockReturnValue({ allGranted: true });
    const onGranted = jest.fn();
    await render(<MicrophoneAccess onGranted={onGranted} />);
    expect(screen.toJSON()).toBeNull();
    expect(onGranted).toHaveBeenCalled();
  });

  it('requests the microphone when it can still ask', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: true });
    await render(<MicrophoneAccess />);
    await pressEnable();
    expect(audio.requestRecordingPermissionsAsync).toHaveBeenCalled();
    expect(screen.queryByText(MIC_PERMISSION_ERROR)).toBeNull();
  });

  it('marks its dialog open while the OS asks, so the lock gate does not treat the pause as a leave', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    let openDuringRequest: boolean | null = null;
    audio.requestRecordingPermissionsAsync.mockImplementation(async () => {
      openDuringRequest = isPermissionPromptOpen();
      return { granted: true };
    });
    await render(<MicrophoneAccess />);
    await pressEnable();
    expect(openDuringRequest).toBe(true);
    expect(isPermissionPromptOpen()).toBe(false);
  });

  it('explains a declined prompt and leaves the button retryable', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    await render(<MicrophoneAccess />);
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
    await render(<MicrophoneAccess />);
    await pressEnable();
    expect(settingsSpy).toHaveBeenCalled();
    expect(audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
    settingsSpy.mockRestore();
  });

  it('shows a failed request inline under the button, and re-enables it', async () => {
    audio.getRecordingPermissionsAsync.mockRejectedValue(new Error('native module missing'));
    await render(<MicrophoneAccess />);
    await pressEnable();
    expect(screen.getByText(MIC_PERMISSION_ERROR)).toBeTruthy();
    expect(screen.getByText('Continue')).toBeTruthy();
  });
});

it('refreshes after granting without relying on an AppState event', async () => {
  (usePermissions as jest.Mock).mockImplementation(jest.requireActual('../../hooks/usePermissions').usePermissions);
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
  audio.requestRecordingPermissionsAsync.mockImplementation(async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
    return { granted: true };
  });
  const onGranted = jest.fn();
  await render(<MicrophoneAccess onGranted={onGranted} />);
  await pressEnable();
  expect(onGranted).toHaveBeenCalledTimes(1);
  expect(screen.toJSON()).toBeNull();
});

it('uses Settings for permanent denial and refreshes when the app returns', async () => {
  (usePermissions as jest.Mock).mockImplementation(jest.requireActual('../../hooks/usePermissions').usePermissions);
  const remove = jest.fn();
  let change!: (state: AppStateStatus) => void;
  const appState = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    change = listener;
    return { remove };
  });
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  const settings = jest.spyOn(Linking, 'openSettings').mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue(undefined);
  const onGranted = jest.fn();
  await render(<MicrophoneAccess onGranted={onGranted} />);
  await fireEvent.press(screen.getByText('Open Settings'));
  expect(screen.getByText(MIC_PERMISSION_ERROR)).toBeTruthy();
  await fireEvent.press(screen.getByText('Open Settings'));
  expect(screen.queryByText(MIC_PERMISSION_ERROR)).toBeNull();
  expect(audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  await act(async () => change('active'));
  expect(onGranted).toHaveBeenCalledTimes(1);
  expect(screen.toJSON()).toBeNull();
  // A revoked grant (or unreadable native permission) disables capture again.
  audio.getRecordingPermissionsAsync.mockRejectedValue(new Error('unavailable'));
  await act(async () => change('active'));
  expect(screen.getByText('Microphone access')).toBeTruthy();
  await screen.unmount();
  expect(remove).toHaveBeenCalled();
  appState.mockRestore();
  settings.mockRestore();
});

it('replaces denial in the shared reflection modal and journal footer with recovery', async () => {
  (usePermissions as jest.Mock).mockReturnValue({ allGranted: false, canAskAgain: false, refresh: jest.fn() });
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await render(<RecordModal
    subject={{ kind: 'part', id: 'p1', name: 'Planner', summary: null }}
    recording={false} duration={0} partialTranscript="" error="Microphone permission denied"
    hint={null} beginRecord={jest.fn(() => false)} onClose={jest.fn()} onStop={jest.fn()}
  />);
  expect(screen.getByText('Planner')).toBeTruthy();
  expect(screen.queryByText('Microphone permission denied')).toBeNull();
  await fireEvent.press(screen.getByText('Open Settings'));
  expect(settings).toHaveBeenCalledTimes(1);
  await screen.rerender(<RecordHeroFooter error="Microphone permission denied" />);
  await fireEvent.press(screen.getByText('Open Settings'));
  expect(settings).toHaveBeenCalledTimes(2);
  settings.mockRestore();
});

it('shows no denial prompt while the initial permission read is unresolved', async () => {
  (usePermissions as jest.Mock).mockImplementation(jest.requireActual('../../hooks/usePermissions').usePermissions);
  let resolve!: (permission: { granted: boolean; canAskAgain: boolean }) => void;
  audio.getRecordingPermissionsAsync.mockReturnValue(new Promise(done => { resolve = done; }));
  const onGranted = jest.fn();
  await render(<MicrophoneAccess onGranted={onGranted} />);
  expect(screen.toJSON()).toBeNull();
  expect(onGranted).not.toHaveBeenCalled();
  await act(async () => resolve({ granted: true, canAskAgain: true }));
  expect(screen.toJSON()).toBeNull();
  expect(onGranted).toHaveBeenCalledTimes(1);
});

it('explains a failed initial check and recovers on the next tap', async () => {
  (usePermissions as jest.Mock).mockImplementation(jest.requireActual('../../hooks/usePermissions').usePermissions);
  audio.getRecordingPermissionsAsync.mockRejectedValueOnce(new Error('bridge unavailable'));
  const onGranted = jest.fn();
  await render(<MicrophoneAccess onGranted={onGranted} />);
  expect(screen.getByText(MIC_PERMISSION_ERROR)).toBeTruthy();
  expect(onGranted).not.toHaveBeenCalled();
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  await pressEnable();
  expect(screen.toJSON()).toBeNull();
  expect(onGranted).toHaveBeenCalledTimes(1);
});

it('explains a failed refresh after a successful permission request', async () => {
  (usePermissions as jest.Mock).mockImplementation(jest.requireActual('../../hooks/usePermissions').usePermissions);
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
  audio.requestRecordingPermissionsAsync.mockImplementationOnce(async () => {
    audio.getRecordingPermissionsAsync.mockRejectedValue(new Error('bridge unavailable'));
    return { granted: true };
  });
  const onGranted = jest.fn();
  await render(<MicrophoneAccess onGranted={onGranted} />);
  await pressEnable();
  expect(screen.getByText(MIC_PERMISSION_ERROR)).toBeTruthy();
  expect(onGranted).not.toHaveBeenCalled();
});

it('explains a rejected native permission prompt and permits another attempt', async () => {
  audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
  audio.requestRecordingPermissionsAsync.mockRejectedValueOnce(new Error('bridge unavailable'));
  await render(<MicrophoneAccess />);
  await pressEnable();
  expect(screen.getByText(MIC_PERMISSION_ERROR)).toBeTruthy();
  audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: true });
  await pressEnable();
  expect(screen.queryByText(MIC_PERMISSION_ERROR)).toBeNull();
});
