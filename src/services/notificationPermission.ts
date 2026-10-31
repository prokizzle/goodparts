import * as Notifications from 'expo-notifications';

import { isNotificationGranted, OPEN_SETTINGS_LABEL } from '../components/onboarding/permissionOutcome';
import { duringPermissionPrompt } from './permissionPromptState';

/**
 * The notification permission as the Reminders screen needs it (GOO-532).
 *
 * The screen used to schedule without ever reading the permission. On Android 13+ scheduling
 * succeeds with POST_NOTIFICATIONS denied, so the switch turned on, the time card appeared, and
 * nothing ever fired. On iOS, someone who skipped onboarding's Notifications row was never shown
 * the prompt at all.
 *
 * - `granted`: reminders can arrive.
 * - `askable`: not granted, but the OS will still show its prompt.
 * - `blocked`: not granted, and only Settings can change it.
 */
export type NotificationAccess = 'granted' | 'askable' | 'blocked';

export const REMINDERS_BLOCKED_MESSAGE =
  'Notifications are off for GoodParts, so reminders can’t arrive. Turn them on in Settings.';
export const REMINDERS_ASKABLE_MESSAGE = 'Reminders need permission to send notifications.';
export const REMINDERS_ALLOW_LABEL = 'Allow notifications';

export interface ReminderPermissionRow {
  message: string;
  actionLabel: string;
  action: 'openSettings' | 'allow';
}

export async function readNotificationAccess(): Promise<NotificationAccess> {
  const permission = await Notifications.getPermissionsAsync();
  if (isNotificationGranted(permission)) return 'granted';
  return permission.canAskAgain === false ? 'blocked' : 'askable';
}

/** Shows the OS prompt if it still can. Resolves whether reminders may be armed. */
export async function ensureNotificationAccess(): Promise<boolean> {
  const access = await readNotificationAccess();
  if (access !== 'askable') return access === 'granted';
  // Marked open so AppLockGate does not read Android's pause for the dialog as a leave (goodparts-81y).
  return isNotificationGranted(await duringPermissionPrompt(() => Notifications.requestPermissionsAsync()));
}

/**
 * The row the Reminders screen shows under the switch, or null. `access` is null until the
 * first read settles. An askable permission with reminders off needs no row: turning the
 * switch on asks.
 */
export function reminderPermissionRow(
  access: NotificationAccess | null,
  remindersEnabled: boolean,
): ReminderPermissionRow | null {
  if (access === 'blocked') {
    return { message: REMINDERS_BLOCKED_MESSAGE, actionLabel: OPEN_SETTINGS_LABEL, action: 'openSettings' };
  }
  if (access === 'askable' && remindersEnabled) {
    return { message: REMINDERS_ASKABLE_MESSAGE, actionLabel: REMINDERS_ALLOW_LABEL, action: 'allow' };
  }
  return null;
}
