import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { getAppLock, setAppLockEnabled, DEFAULT_APP_LOCK, onAppLockChange } from '../appLockPreferences';
import { updateCuriosityWidgetAppLock } from '../curiosityWidget';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('../curiosityWidget', () => ({ updateCuriosityWidgetAppLock: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
  (updateCuriosityWidgetAppLock as jest.Mock).mockClear();
  (Sentry.captureException as jest.Mock).mockClear();
});

describe('getAppLock', () => {
  it('is disabled by default', () => {
    expect(DEFAULT_APP_LOCK).toEqual({ enabled: false });
  });

  it('returns enabled when stored value is "true"', async () => {
    getItem.mockResolvedValue('true');
    expect(await getAppLock()).toEqual({ enabled: true });
  });

  it('returns disabled for any other stored value', async () => {
    getItem.mockResolvedValue(null);
    expect(await getAppLock()).toEqual({ enabled: false });
    getItem.mockResolvedValue('false');
    expect(await getAppLock()).toEqual({ enabled: false });
  });
});

describe('setAppLockEnabled', () => {
  it('writes "true" when enabling', async () => {
    await setAppLockEnabled(true);
    expect(setItem).toHaveBeenCalledWith('goodparts:applock', 'true');
    expect(updateCuriosityWidgetAppLock).toHaveBeenCalledWith(true);
  });

  it('writes "false" when disabling', async () => {
    await setAppLockEnabled(false);
    expect(setItem).toHaveBeenCalledWith('goodparts:applock', 'false');
    expect(updateCuriosityWidgetAppLock).toHaveBeenCalledWith(false);
  });

  // GOO-1108: the preference is the lock. A widget that could not be republished after it was
  // written used to fail the enable, so onboarding said "Couldn't turn this on" while the lock
  // was on, and the error reached nobody.
  it('resolves once the preference is written, even when the widget cannot be republished, and reports it', async () => {
    const error = new Error('widget publish failed');
    (updateCuriosityWidgetAppLock as jest.Mock).mockRejectedValueOnce(error);
    await expect(setAppLockEnabled(true)).resolves.toBeUndefined();
    expect(setItem).toHaveBeenCalledWith('goodparts:applock', 'true');
    expect(Sentry.captureException).toHaveBeenCalledWith(error, {
      tags: { flow: 'appLock', step: 'widget' },
      extra: { enabled: true },
    });
  });

  it('still fails when the preference itself cannot be written, and never republishes the widget', async () => {
    setItem.mockRejectedValueOnce(new Error('disk full'));
    await expect(setAppLockEnabled(true)).rejects.toThrow('disk full');
    expect(updateCuriosityWidgetAppLock).not.toHaveBeenCalled();
  });
});

// GOO-1108: AppLockGate read the preference only at mount and on `active`, so the first Home after
// turning the lock on did not lock. Every write is published to it.
describe('onAppLockChange', () => {
  it('tells listeners each written value, once it is written, until they unsubscribe', async () => {
    const listener = jest.fn();
    const unsubscribe = onAppLockChange(listener);
    let written = false;
    setItem.mockImplementationOnce(async () => {
      expect(listener).not.toHaveBeenCalled();
      written = true;
    });
    await setAppLockEnabled(true);
    expect(written).toBe(true);
    expect(listener).toHaveBeenLastCalledWith(true);
    await setAppLockEnabled(false);
    expect(listener).toHaveBeenLastCalledWith(false);
    unsubscribe();
    await setAppLockEnabled(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('tells nobody when the write fails', async () => {
    const listener = jest.fn();
    const unsubscribe = onAppLockChange(listener);
    setItem.mockRejectedValueOnce(new Error('disk full'));
    await expect(setAppLockEnabled(true)).rejects.toThrow('disk full');
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
