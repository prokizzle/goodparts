import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { updateCuriosityWidgetAppLock } from './curiosityWidget';

const APP_LOCK_KEY = 'goodparts:applock';

export interface AppLockPrefs {
  enabled: boolean;
}

export const DEFAULT_APP_LOCK: AppLockPrefs = { enabled: false };

type AppLockListener = (enabled: boolean) => void;
let listeners: readonly AppLockListener[] = [];

/**
 * Hears every written value, the moment it is written (GOO-1108). AppLockGate subscribes: it read
 * the preference only at mount and on `active`, so the first Home after turning the lock on did
 * not lock (Android's biometric prompt need not pause the activity, and on iOS the `active` read
 * could land before the write).
 */
export function onAppLockChange(listener: AppLockListener): () => void {
  listeners = [...listeners, listener];
  return () => {
    listeners = listeners.filter((candidate) => candidate !== listener);
  };
}

export async function getAppLock(): Promise<AppLockPrefs> {
  return { enabled: (await AsyncStorage.getItem(APP_LOCK_KEY)) === 'true' };
}

/**
 * Writes the preference, which is the lock: AppLockGate reads it. A failed write rejects.
 *
 * The widget republish after it never fails the call (GOO-1108). It used to: the write had
 * landed, the gate locked on the next background, and the caller still said the lock could not
 * be turned on. The failure goes to Sentry with the whole error instead, so a widget that could
 * still show a question while locked is seen.
 */
export async function setAppLockEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(APP_LOCK_KEY, enabled ? 'true' : 'false');
  for (const listener of listeners) listener(enabled);
  try {
    await updateCuriosityWidgetAppLock(enabled);
  } catch (error: unknown) {
    Sentry.captureException(error, { tags: { flow: 'appLock', step: 'widget' }, extra: { enabled } });
  }
}
