jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('../../supabase/config', () => ({ requireSupabaseSession: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ registerPushToken: jest.fn() }));
jest.mock('../pushTokenRegistration', () => {
  const actual = jest.requireActual('../pushTokenRegistration');
  return { ...actual, pushPlatform: jest.fn(() => 'ios') };
});

import * as Sentry from '@sentry/react-native';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireSupabaseSession } from '../../supabase/config';
import { NoSupabaseSessionError } from '../../supabase/sessionRead';
import { registerPushToken } from '../../supabase/journal';
import { pushPlatform } from '../pushTokenRegistration';
import { isPermissionPromptOpen } from '../permissionPromptState';
import { registerForPushNotifications, syncPushTokenToServer } from '../pushTokenSync';

const PUSH_ADDRESS = 'ExponentPushToken[push-sync-test]';
const UID = 'c1111111-1111-1111-1111-111111111111';

const mockGetPermissions = jest.mocked(Notifications.getPermissionsAsync);
const mockRequestPermissions = jest.mocked(Notifications.requestPermissionsAsync);
const mockGetToken = jest.mocked(Notifications.getExpoPushTokenAsync);
const mockGetItem = jest.mocked(AsyncStorage.getItem);
const mockSetItem = jest.mocked(AsyncStorage.setItem);
const mockRequireSession = jest.mocked(requireSupabaseSession);
const mockRegisterToken = jest.mocked(registerPushToken);
const mockPushPlatform = jest.mocked(pushPlatform);

describe('registerForPushNotifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetPermissions.mockResolvedValue({ status: 'granted' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    mockRequestPermissions.mockResolvedValue({ status: 'granted' } as Awaited<ReturnType<typeof Notifications.requestPermissionsAsync>>);
    mockGetToken.mockResolvedValue({ data: PUSH_ADDRESS } as Awaited<ReturnType<typeof Notifications.getExpoPushTokenAsync>>);
  });

  it('mints a token when permission is granted', async () => {
    await expect(registerForPushNotifications()).resolves.toBe(PUSH_ADDRESS);
    expect(mockRequestPermissions).not.toHaveBeenCalled();
    expect(mockGetToken).toHaveBeenCalledTimes(1);
  });

  it('does not log minted tokens outside development builds', async () => {
    const wasDev = __DEV__;
    Object.defineProperty(globalThis, '__DEV__', { configurable: true, value: false });
    const log = jest.spyOn(console, 'log').mockImplementation();
    try {
      await expect(registerForPushNotifications()).resolves.toBe(PUSH_ADDRESS);
      expect(log).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, '__DEV__', { configurable: true, value: wasDev });
      log.mockRestore();
    }
  });

  it('skips permission prompts on launch and only requests from an opted-in surface', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'denied' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    await expect(registerForPushNotifications()).resolves.toBeNull();
    expect(mockRequestPermissions).not.toHaveBeenCalled();
    expect(mockGetToken).not.toHaveBeenCalled();

    mockGetPermissions.mockResolvedValue({ status: 'undetermined' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    mockRequestPermissions.mockResolvedValue({ status: 'denied' } as Awaited<ReturnType<typeof Notifications.requestPermissionsAsync>>);
    await expect(registerForPushNotifications('request')).resolves.toBeNull();
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1);
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it('marks its dialog open while the OS asks (goodparts-81y)', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'undetermined' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    let openDuringRequest: boolean | null = null;
    mockRequestPermissions.mockImplementation(async () => {
      openDuringRequest = isPermissionPromptOpen();
      return { status: 'granted' } as Awaited<ReturnType<typeof Notifications.requestPermissionsAsync>>;
    });
    await expect(registerForPushNotifications('request')).resolves.toBe(PUSH_ADDRESS);
    expect(openDuringRequest).toBe(true);
    expect(isPermissionPromptOpen()).toBe(false);
  });

  it('mints after a user-initiated permission grant', async () => {
    mockGetPermissions.mockResolvedValue({ status: 'undetermined' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    await expect(registerForPushNotifications('request')).resolves.toBe(PUSH_ADDRESS);
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1);
    expect(mockGetToken).toHaveBeenCalledTimes(1);
  });

  it('warns and skips errors caused by missing FCM configuration or a transient Expo outage', async () => {
    mockGetToken.mockRejectedValueOnce(new Error('Default FirebaseApp is not initialized'));
    await expect(registerForPushNotifications()).resolves.toBeNull();
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      'Push token unavailable: FCM not configured for this platform',
      expect.objectContaining({ level: 'warning' }),
    );

    mockGetToken.mockRejectedValueOnce(new Error('Gateway Timeout while fetching Expo token'));
    await expect(registerForPushNotifications()).resolves.toBeNull();
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      'Push token unavailable: Expo token service transient failure',
      expect.objectContaining({ level: 'warning' }),
    );
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports other token errors at exception level', async () => {
    const error = new Error('invalid Expo project configuration');
    mockGetToken.mockRejectedValue(error);
    const log = jest.spyOn(console, 'error').mockImplementation();
    await expect(registerForPushNotifications()).resolves.toBeNull();
    expect(Sentry.captureException).toHaveBeenCalledWith(error, expect.any(Object));
    expect(log).toHaveBeenCalledWith('Failed to get push token:', error);
    log.mockRestore();
  });
});

describe('syncPushTokenToServer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPushPlatform.mockReturnValue('ios');
    mockGetPermissions.mockResolvedValue({ status: 'granted' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    mockGetToken.mockResolvedValue({ data: PUSH_ADDRESS } as Awaited<ReturnType<typeof Notifications.getExpoPushTokenAsync>>);
    mockRequireSession.mockResolvedValue(UID);
    mockGetItem.mockResolvedValue(null);
    mockRegisterToken.mockResolvedValue(undefined);
    mockSetItem.mockResolvedValue(undefined);
  });

  it('skips platforms without push delivery and does nothing without a token', async () => {
    mockPushPlatform.mockReturnValue(null);
    await syncPushTokenToServer();
    expect(mockGetToken).not.toHaveBeenCalled();
    expect(mockRequireSession).not.toHaveBeenCalled();

    mockPushPlatform.mockReturnValue('ios');
    mockGetPermissions.mockResolvedValue({ status: 'denied' } as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
    await syncPushTokenToServer();
    expect(mockRequireSession).not.toHaveBeenCalled();
  });

  it('quietly skips a missing session and remembers only a successful registration', async () => {
    mockRequireSession.mockRejectedValueOnce(new NoSupabaseSessionError());
    await syncPushTokenToServer();
    expect(mockRegisterToken).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();

    mockRequireSession.mockResolvedValue(UID);
    await syncPushTokenToServer();
    expect(mockRegisterToken).toHaveBeenCalledWith(PUSH_ADDRESS, 'ios');
    expect(mockSetItem).toHaveBeenCalledWith(
      'goodparts.pushRegistration',
      JSON.stringify({ token: PUSH_ADDRESS, uid: UID }),
    );
  });

  it('skips an unchanged token and registers when either stored value differs', async () => {
    mockGetItem.mockResolvedValue(JSON.stringify({ token: PUSH_ADDRESS, uid: UID }));
    await syncPushTokenToServer();
    expect(mockRegisterToken).not.toHaveBeenCalled();

    for (const raw of [
      JSON.stringify({ token: 'ExponentPushToken[old]', uid: UID }),
      JSON.stringify({ token: PUSH_ADDRESS, uid: 'd2222222-2222-2222-2222-222222222222' }),
      JSON.stringify({ token: PUSH_ADDRESS }),
      JSON.stringify({ token: 42, uid: null }),
      'null',
      'not-json',
    ]) {
      mockGetItem.mockResolvedValue(raw);
      await syncPushTokenToServer();
    }
    expect(mockRegisterToken).toHaveBeenCalledTimes(6);
  });

  it('treats unreadable stored state as never registered and retries the server write', async () => {
    mockGetItem.mockRejectedValue(new Error('storage unavailable'));
    await syncPushTokenToServer();
    expect(mockRegisterToken).toHaveBeenCalledWith(PUSH_ADDRESS, 'ios');
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('keeps post-token failures best-effort and quiet when sign-out races the write', async () => {
    mockRegisterToken.mockRejectedValueOnce(new NoSupabaseSessionError());
    await expect(syncPushTokenToServer()).resolves.toBeUndefined();
    expect(mockSetItem).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();

    const sessionError = new Error('session service failed');
    mockRequireSession.mockRejectedValueOnce(sessionError);
    await expect(syncPushTokenToServer()).resolves.toBeUndefined();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      sessionError,
      expect.objectContaining({ tags: { module: 'notifications', flow: 'syncPushTokenToServer' } }),
    );

    mockRegisterToken.mockRejectedValueOnce(new Error('network unavailable'));
    await expect(syncPushTokenToServer()).resolves.toBeUndefined();
    expect(mockSetItem).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'network unavailable' }),
      expect.objectContaining({ tags: { module: 'notifications', flow: 'syncPushTokenToServer' } }),
    );
  });
});
