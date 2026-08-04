import * as Sentry from '@sentry/react-native';
import {
  getReminders,
  setReminders,
  WEEKDAYS_MASK,
  type ReminderPrefs,
} from './reminderPreferences';
import { scheduleReminders } from './notifications';

/**
 * Why this is a service and not a handler inside a screen:
 *
 * "Persist the preference, then (re)schedule the notifications" lived inline in
 * app/settings/reminders.tsx's commit(). Onboarding had nothing to call, so its
 * Notifications row requested the permission and stopped there — the user
 * granted it, saw a green check, and was never sent anything.
 *
 * Same shape as the App lock defect: the real flow existed, but only inside a
 * screen, so the second caller could not reach it.
 */

/**
 * The single funnel for changing reminders. Persists first, then schedules, so a
 * failure between the two leaves a stored preference with no schedule — which
 * the boot-time restoreScheduledReminders() repairs — rather than a live
 * schedule the app has no record of and cannot later cancel.
 */
export async function applyReminders(prefs: ReminderPrefs): Promise<boolean> {
  await setReminders(prefs);
  return scheduleReminders(prefs);
}

/**
 * Turns reminders on after the user grants the notification permission, and
 * returns what was actually applied so a caller can tell them the schedule.
 *
 * Only `enabled` is forced. Onboarding is reachable again after a user has
 * chosen their own time, and overwriting a deliberate 9pm reminder with the
 * 7:30am default would be its own small betrayal.
 *
 * The empty-mask guard mirrors the one in the Settings screen's toggle: an
 * enabled reminder with no days selected schedules nothing, which would leave
 * the permission row confirming something that does not happen — the exact
 * defect this change exists to remove.
 */
export async function enableRemindersFromPermissionGrant(): Promise<ReminderPrefs | null> {
  try {
    const current = await getReminders();
    const next: ReminderPrefs = {
      ...current,
      enabled: true,
      weekdays: current.weekdays === 0 ? WEEKDAYS_MASK : current.weekdays,
    };
    // The preference is deliberately kept even when scheduling fails: it is the
    // user's stated intent, and boot-time restoreScheduledReminders() retries
    // the schedule. Only the claim of success is withheld, because a caller that
    // paints a confirmation must not do so over notifications that never armed.
    return (await applyReminders(next)) ? next : null;
  } catch (e) {
    // Never throws: the caller invokes this from an unawaited onPress handler,
    // so a rejection would surface as an unhandled promise rejection instead of
    // a row that simply does not turn green. Reported rather than swallowed,
    // matching how notifications.ts handles its own failures.
    Sentry.captureException(e, {
      tags: { module: 'reminders', phase: 'activation', operation: 'enable', flow: 'onboarding' },
    });
    return null;
  }
}
