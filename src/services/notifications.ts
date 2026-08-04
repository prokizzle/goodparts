import * as Notifications from 'expo-notifications';
import * as Sentry from '@sentry/react-native';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getReminders, buildWeeklyTriggers, type ReminderPrefs } from './reminderPreferences';
import { toError, isUnsupportedPushEnvironmentError } from '../utils/errors';

const SILENT_PUSH_TASK = 'SILENT_PUSH_TASK';
const ENTRY_PROCESSING_TASK = 'ENTRY_PROCESSING_TASK';

// Tags the local notifications this app schedules as daily-practice reminders so
// cancelReminders can find and clear exactly those without touching push.
const REMINDER_KIND = 'goodparts-reminder';

TaskManager.defineTask(SILENT_PUSH_TASK, async ({ data, error }) => {
  try {
    if (error) {
      Sentry.captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
          tags: {
            module: 'notifications',
            phase: 'task',
            operation: 'silent_push_error',
            flow: 'silentPushTask',
          },
        }
      );
      return;
    }
    if (__DEV__) console.log('Silent push received:', data);
    // The cloud function sends { type: 'entry_updated', entryId: '...' }
    if ((data as any)?.type === 'entry_updated') {
      // Reload entries from Firestore to get updated analysis
      const { useJournalStore } = await import('../store/journalStore');
      await useJournalStore.getState().loadAll();
    }
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: 'silent_push_handler',
        flow: 'silentPushTask',
      },
    });
  }
});

TaskManager.defineTask(ENTRY_PROCESSING_TASK, async ({ data, error }) => {
  try {
    if (error) {
      Sentry.captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
          tags: {
            module: 'notifications',
            phase: 'task',
            operation: 'entry_processing_error',
            flow: 'entryProcessingTask',
          },
        }
      );
      return;
    }
    if (__DEV__) console.log('Background entry processing triggered');
    const { useJournalStore } = await import('../store/journalStore');
    await useJournalStore.getState().loadAll();
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: 'entry_processing_handler',
        flow: 'entryProcessingTask',
      },
    });
  }
});

export async function registerForPushNotifications(): Promise<string | null> {
  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    const tokenData = await Notifications.getExpoPushTokenAsync();
    if (__DEV__) console.log('Expo push token:', tokenData.data);
    return tokenData.data;
  } catch (e) {
    // Android builds without an FCM `googleServicesFile` can't mint a push
    // token — `getExpoPushTokenAsync` throws "Default FirebaseApp is not
    // initialized". That's an expected config gap (local reminders still work),
    // not an actionable crash, so record it at warning level rather than
    // spamming the error stream on every launch (GOODPARTS-IOS-M).
    if (isUnsupportedPushEnvironmentError(e)) {
      Sentry.captureMessage('Push token unavailable: FCM not configured for this platform', {
        level: 'warning',
        tags: {
          module: 'notifications',
          phase: 'register',
          operation: 'push_token',
          flow: 'notifications',
        },
        // Keep the original message so a misclassification (or an upstream
        // wording change) is still diagnosable without re-raising to error.
        extra: { originalMessage: toError(e).message },
      });
      return null;
    }
    Sentry.captureException(toError(e), {
      tags: {
        module: 'notifications',
        phase: 'register',
        operation: 'push_token',
        flow: 'notifications',
      },
    });
    console.error('Failed to get push token:', e);
    return null;
  }
}

export async function setupNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'GoodParts',
      importance: Notifications.AndroidImportance.MAX,
    });
  }
}

// expo-notifications has no native "these weekdays" trigger, so a recurring
// reminder is N weekly triggers (one per selected day). They all carry the same
// REMINDER_KIND so we can clear the whole set before rescheduling.
export async function cancelReminders(): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => (n.content.data as { kind?: string } | undefined)?.kind === REMINDER_KIND)
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch (e) {
    Sentry.captureException(e, {
      tags: { module: 'notifications', phase: 'reminders', operation: 'cancel', flow: 'reminders' },
    });
  }
}

/**
 * Returns whether the requested schedule is now in force — true when the
 * triggers were registered, and true for disabled prefs, where "nothing
 * scheduled" IS the requested state.
 *
 * It reports rather than throws because callers here are fire-and-forget, but a
 * caller that paints a confirmation needs to know: this function captures its
 * own exceptions, so without a return value a total scheduling failure is
 * indistinguishable from success, and onboarding would show a green check over
 * notifications that will never arrive.
 */
export async function scheduleReminders(prefs: ReminderPrefs): Promise<boolean> {
  await cancelReminders();
  if (!prefs.enabled) return true;
  try {
    const triggers = buildWeeklyTriggers(prefs);
    await Promise.all(
      triggers.map((t) =>
        Notifications.scheduleNotificationAsync({
          content: {
            title: 'A moment with your parts',
            body: 'Take a breath and check in with how you’re feeling.',
            data: { kind: REMINDER_KIND },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            weekday: t.weekday,
            hour: t.hour,
            minute: t.minute,
          },
        }),
      ),
    );
    return true;
  } catch (e) {
    Sentry.captureException(e, {
      tags: { module: 'notifications', phase: 'reminders', operation: 'schedule', flow: 'reminders' },
    });
    return false;
  }
}

// Called on app boot to re-apply the user's saved reminder schedule.
export async function restoreScheduledReminders(): Promise<void> {
  const prefs = await getReminders();
  if (prefs.enabled) await scheduleReminders(prefs);
  // Clear any schedule left over from a previous run where reminders were on.
  else await cancelReminders();
}
