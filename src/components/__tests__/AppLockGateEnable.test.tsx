import { AppState, Text, type AppStateStatus } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';

import { AppLockGate } from '../AppLockGate';
import { getAppLock, setAppLockEnabled } from '../../services/appLockPreferences';
import { enableAppLockWithBiometrics } from '../../services/biometricAppLock';

/**
 * GOO-1108: the gate read the preference only at mount and on `active`. Android's biometric prompt
 * need not pause the activity, and on iOS the `active` read could land before the write, so the
 * first Home after turning the lock on did not lock. Here the real preference module and the real
 * enable flow drive the gate, with only storage and the native modules mocked.
 */
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStorage.set(key, value);
    },
  },
}));
jest.mock('../../services/curiosityWidget', () => ({ updateCuriosityWidgetAppLock: jest.fn(async () => {}) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../services/recording', () => ({
  adoptLiveRecording: jest.fn(() => null),
  stopRecording: jest.fn(() => Promise.resolve(null)),
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));
jest.mock('../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual<typeof import('../../design-tokens/colors')>('../../design-tokens/colors');
  const { makeTypography } = jest.requireActual<typeof import('../../design-tokens/typography')>(
    '../../design-tokens/typography',
  );
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const auth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;
let listeners: ((state: AppStateStatus) => void)[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.clear();
  listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.push(listener);
    return { remove: jest.fn() } as never;
  });
});
afterEach(() => jest.restoreAllMocks());

const emit = (state: AppStateStatus) => act(async () => {
  for (const listener of listeners) listener(state);
});

async function renderWithLockOff() {
  await render(<AppLockGate><Text>journal</Text></AppLockGate>);
  await act(async () => {
    await getAppLock();
  });
  expect(screen.getByText('journal')).toBeTruthy();
}

describe('AppLockGate follows the preference as it is written', () => {
  it('locks on the first Home after the biometric enable (onboarding and Settings), with no `active` between', async () => {
    await renderWithLockOff();
    await act(async () => {
      expect(await enableAppLockWithBiometrics()).toEqual({ ok: true });
    });
    await emit('background');
    expect(screen.getByText('GoodParts is locked')).toBeTruthy();
  });

  it('locks on the first Home after a direct write', async () => {
    await renderWithLockOff();
    await act(async () => setAppLockEnabled(true));
    await emit('background');
    expect(screen.getByText('GoodParts is locked')).toBeTruthy();
  });

  it('stops locking as soon as Settings turns it off', async () => {
    mockStorage.set('goodparts:applock', 'true');
    await render(<AppLockGate><Text>journal</Text></AppLockGate>);
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
    await act(async () => setAppLockEnabled(false));
    await emit('background');
    expect(screen.getByText('journal')).toBeTruthy();
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
  });

  // An `active` read that started before the write must not put back the value it read.
  it('keeps the written value over an `active` read that was already on its way', async () => {
    await renderWithLockOff();
    const AsyncStorage = jest.requireMock('@react-native-async-storage/async-storage').default;
    const getItem = AsyncStorage.getItem;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    AsyncStorage.getItem = async () => {
      await held;
      return null; // the value from before the write
    };
    await emit('active');
    AsyncStorage.getItem = getItem;
    await act(async () => setAppLockEnabled(true));
    await act(async () => release());
    await emit('background');
    expect(screen.getByText('GoodParts is locked')).toBeTruthy();
  });
});
