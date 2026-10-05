import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAppLock, setAppLockEnabled, DEFAULT_APP_LOCK } from '../appLockPreferences';
import { updateCuriosityWidgetAppLock } from '../curiosityWidget';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('../curiosityWidget', () => ({ updateCuriosityWidgetAppLock: jest.fn().mockResolvedValue(undefined) }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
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
});
