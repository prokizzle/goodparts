import * as Notifications from 'expo-notifications';

import {
  ensureNotificationAccess,
  readNotificationAccess,
  reminderPermissionRow,
  REMINDERS_ALLOW_LABEL,
  REMINDERS_ASKABLE_MESSAGE,
  REMINDERS_BLOCKED_MESSAGE,
} from '../notificationPermission';
import { isPermissionPromptOpen } from '../permissionPromptState';
import { OPEN_SETTINGS_LABEL } from '../../components/onboarding/permissionOutcome';

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
}));

const mockGet = Notifications.getPermissionsAsync as jest.Mock;
const mockRequest = Notifications.requestPermissionsAsync as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('readNotificationAccess', () => {
  it('is granted when the OS says so', async () => {
    mockGet.mockResolvedValue({ granted: true, status: 'granted', canAskAgain: true });
    await expect(readNotificationAccess()).resolves.toBe('granted');
  });

  it('is askable while the OS will still show the prompt', async () => {
    mockGet.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
    await expect(readNotificationAccess()).resolves.toBe('askable');
  });

  it('is blocked once the OS will not ask again', async () => {
    mockGet.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: false });
    await expect(readNotificationAccess()).resolves.toBe('blocked');
  });
});

describe('ensureNotificationAccess', () => {
  it('does not prompt when already granted', async () => {
    mockGet.mockResolvedValue({ granted: true, canAskAgain: true });
    await expect(ensureNotificationAccess()).resolves.toBe(true);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('prompts when it still can, and reports the answer', async () => {
    mockGet.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
    mockRequest.mockResolvedValueOnce({ granted: true }).mockResolvedValueOnce({ status: 'denied' });
    await expect(ensureNotificationAccess()).resolves.toBe(true);
    await expect(ensureNotificationAccess()).resolves.toBe(false);
  });

  it('marks its dialog open while the OS asks (goodparts-81y: Android pauses the activity for it)', async () => {
    mockGet.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
    let openDuringRequest: boolean | null = null;
    mockRequest.mockImplementation(async () => {
      openDuringRequest = isPermissionPromptOpen();
      return { granted: true };
    });
    await expect(ensureNotificationAccess()).resolves.toBe(true);
    expect(openDuringRequest).toBe(true);
    expect(isPermissionPromptOpen()).toBe(false);
  });

  it('does not prompt once blocked', async () => {
    mockGet.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: false });
    await expect(ensureNotificationAccess()).resolves.toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('reminderPermissionRow', () => {
  it('shows nothing while access is granted or not yet read', () => {
    expect(reminderPermissionRow('granted', true)).toBeNull();
    expect(reminderPermissionRow(null, true)).toBeNull();
  });

  it('points at Settings once blocked, whether or not reminders are on', () => {
    const row = { message: REMINDERS_BLOCKED_MESSAGE, actionLabel: OPEN_SETTINGS_LABEL, action: 'openSettings' };
    expect(reminderPermissionRow('blocked', true)).toEqual(row);
    expect(reminderPermissionRow('blocked', false)).toEqual(row);
  });

  it('offers the prompt for reminders that are on but never allowed', () => {
    expect(reminderPermissionRow('askable', true)).toEqual({
      message: REMINDERS_ASKABLE_MESSAGE,
      actionLabel: REMINDERS_ALLOW_LABEL,
      action: 'allow',
    });
  });

  it('stays quiet about an askable permission while reminders are off: the switch will ask', () => {
    expect(reminderPermissionRow('askable', false)).toBeNull();
  });
});
