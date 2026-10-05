import AsyncStorage from '@react-native-async-storage/async-storage';
import { updateCuriosityWidgetAppLock } from './curiosityWidget';

const APP_LOCK_KEY = 'goodparts:applock';

export interface AppLockPrefs {
  enabled: boolean;
}

export const DEFAULT_APP_LOCK: AppLockPrefs = { enabled: false };

export async function getAppLock(): Promise<AppLockPrefs> {
  return { enabled: (await AsyncStorage.getItem(APP_LOCK_KEY)) === 'true' };
}

export async function setAppLockEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(APP_LOCK_KEY, enabled ? 'true' : 'false');
  await updateCuriosityWidgetAppLock(enabled);
}
