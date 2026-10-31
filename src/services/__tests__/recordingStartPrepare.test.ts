import { AudioModule } from 'expo-audio';

import { isPermissionPromptOpen } from '../permissionPromptState';
import { PERMISSION_TIMEOUT_MS, prepareRecordingStart, type PrepareRecordingDeps } from '../recordingStartPrepare';

jest.mock('expo-audio', () => ({
  AudioModule: {
    getRecordingPermissionsAsync: jest.fn(),
    requestRecordingPermissionsAsync: jest.fn(),
  },
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock('../insightSpeech', () => ({ stopInsightSpeech: jest.fn(() => Promise.resolve()) }));

const audio = AudioModule as unknown as {
  getRecordingPermissionsAsync: jest.Mock;
  requestRecordingPermissionsAsync: jest.Mock;
};

function deps(): PrepareRecordingDeps {
  return {
    drainPendingAutoStop: jest.fn(() => Promise.resolve()),
    getActiveTranscriber: () => ({ prepare: jest.fn(() => Promise.resolve()) }) as never,
    contextReadyTimeoutMs: 1_000,
    claimAudioSession: jest.fn(),
    myGen: 1,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

// goodparts-81y: requesting an already granted permission still launches Android's
// GrantPermissionsActivity, which pauses the activity for ~90 ms. React Native reports that as
// background → active, and AppLockGate locked and prompted on every recording start.
describe('prepareRecordingStart microphone permission', () => {
  it('never asks the OS again once the microphone is granted', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
    await expect(prepareRecordingStart(deps())).resolves.toEqual({ ok: true });
    expect(audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
  });

  it('asks only while not granted, and marks its own dialog open so the lock gate ignores the pause', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    let openDuringRequest: boolean | null = null;
    audio.requestRecordingPermissionsAsync.mockImplementation(async () => {
      openDuringRequest = isPermissionPromptOpen();
      return { granted: true };
    });
    await expect(prepareRecordingStart(deps())).resolves.toEqual({ ok: true });
    expect(audio.requestRecordingPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(openDuringRequest).toBe(true);
    expect(isPermissionPromptOpen()).toBe(false);
  });

  it('reports a declined request', async () => {
    audio.getRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    await expect(prepareRecordingStart(deps())).resolves.toEqual({ ok: false, reason: 'permission_denied' });
    expect(isPermissionPromptOpen()).toBe(false);
  });

  it('never asks once the permission read has timed out, even if that read settles later', async () => {
    jest.useFakeTimers();
    try {
      audio.getRecordingPermissionsAsync.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ granted: false, canAskAgain: true }), PERMISSION_TIMEOUT_MS + 1_000)),
      );
      audio.requestRecordingPermissionsAsync.mockResolvedValue({ granted: true });
      const start = prepareRecordingStart(deps());
      const outcome = expect(start).rejects.toThrow('Could not request microphone permission. Please try again.');
      await jest.advanceTimersByTimeAsync(PERMISSION_TIMEOUT_MS);
      await outcome;
      await jest.advanceTimersByTimeAsync(2_000);
      expect(audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
