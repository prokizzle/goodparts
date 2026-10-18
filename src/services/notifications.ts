import * as Notifications from 'expo-notifications';
import * as Sentry from '@sentry/react-native';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getReminders, type ReminderPrefs } from './reminderPreferences';
import {
  ANDROID_NOTIFICATION_CHANNEL,
  REMINDER_KIND,
  buildNotificationHandler,
} from './notificationConstants';
import { entryPushTapFromResponse, type EntryPushTap } from './entryPushTapRoute';
import { handleEntryProcessingTask, handleSilentPushTask } from './entryNotificationTasks';
import { QUESTION_CATEGORY, questionCategoryActions, type ReminderQuestion } from './questionReminder';
import { runReminderSchedule } from './reminderScheduler';
import { getAskedQuestion, saveAskedQuestion } from './questionReminderState';
import { answerFromResponse, clearPendingReminderAnswers, retryPendingReminderAnswers, submitReminderAnswer } from './reminderAnswer';
import { getAppLock } from './appLockPreferences';
export { registerForPushNotifications, syncPushTokenToServer } from './pushTokenSync';

const SILENT_PUSH_TASK = 'SILENT_PUSH_TASK';
const ENTRY_PROCESSING_TASK = 'ENTRY_PROCESSING_TASK';

const refreshEntries = async () => {
  const { useJournalStore } = await import('../store/journalStore');
  await useJournalStore.getState().loadAll();
};

TaskManager.defineTask(SILENT_PUSH_TASK, async ({ data, error }) => {
  await handleSilentPushTask({ data, error }, refreshEntries, () => {
    if (__DEV__) console.log('Silent push received:', data);
  });
});

TaskManager.defineTask(ENTRY_PROCESSING_TASK, async ({ data, error }) => {
  await handleEntryProcessingTask({ data, error }, refreshEntries, () => {
    if (__DEV__) console.log('Background entry processing triggered');
  });
});

/**
 * An answer typed into a question reminder (GOO-585), sent as a text entry on its prompt. A
 * response that is not one (a tap, another notification) is ignored here; the entry tap router
 * handles its own.
 */
async function handleReminderAnswer(response: unknown): Promise<void> {
  const answer = answerFromResponse(response, Date.now());
  if (!answer) return;
  const outcome = await submitReminderAnswer(answer);
  // Sent, stored on the device, or dropped on purpose, it is handled: a later launch must not read
  // the same response again. One that could be neither sent nor stored keeps the response, so the
  // next launch tries it again.
  if (outcome === 'saved' || outcome === 'kept' || outcome === 'dropped') Notifications.clearLastNotificationResponse();
  if (outcome !== 'saved') return;
  // The journal shows the new entry and drops the answered prompt; a launch for the answer alone
  // may have no journal loaded yet, which is fine.
  await refreshEntries().catch(() => {});
}

// Android delivers an action that does not open the app to a registered task when the app is not
// running (expo-notifications' handleNotificationResponse); setupNotifications registers it.
const REMINDER_ANSWER_TASK = 'REMINDER_ANSWER_TASK';
TaskManager.defineTask(REMINDER_ANSWER_TASK, async ({ data, error }) => {
  if (error) {
    Sentry.captureException(error, { tags: { flow: 'reminderAnswer' } });
    return;
  }
  await handleReminderAnswer(data);
});

// iOS delivers it to this listener in every app state, Android while the app runs. Registered at
// module scope, so a launch made for the response still finds it (Expo's guidance for actions).
// A response both paths see is sent once: the key is the notification's, and a second submit of
// it waits out the first.
Notifications.addNotificationResponseReceivedListener((response) => {
  void handleReminderAnswer(response);
});

export async function setupNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: buildNotificationHandler,
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNEL.id, {
      name: ANDROID_NOTIFICATION_CHANNEL.name,
      importance: Notifications.AndroidImportance.MAX,
    });
  }

  // The question reminder's typed answer (GOO-585). Registered at run time, so no native change:
  // a reminder without the category, and every build before this one, offers no answer.
  try {
    await Notifications.setNotificationCategoryAsync(QUESTION_CATEGORY, questionCategoryActions(Platform.OS));
    if (Platform.OS === 'android') await Notifications.registerTaskAsync(REMINDER_ANSWER_TASK);
  } catch (e) {
    Sentry.captureException(e, { tags: { module: 'notifications', phase: 'reminders', operation: 'category', flow: 'reminderAnswer' } });
  }
  // An answer that launched the app before the listener above could hear it.
  void handleReminderAnswer(Notifications.getLastNotificationResponse());
}

/**
 * Route both a cold-start notification and later notification taps through one parser.
 * An entry push either names its entry (legacy) or, since GOO-866, only its outcome; see
 * `entryPushTapRoute.ts` for how the latter picks an entry.
 */
export function observeEntryNotificationResponses(onTap: (tap: EntryPushTap) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    const tap = entryPushTapFromResponse(response);
    if (!tap) return;
    onTap(tap);
    Notifications.clearLastNotificationResponse();
  };
  handle(Notifications.getLastNotificationResponse());
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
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
export function scheduleReminders(prefs: ReminderPrefs): Promise<boolean> {
  // One at a time: two interleaved cancel-then-schedule runs would leave both sets scheduled.
  const run = scheduleChain.then(() => scheduleNow(prefs));
  scheduleChain = run.then(() => undefined, () => undefined);
  return run;
}

let scheduleChain: Promise<void> = Promise.resolve();

/** Home's questions, in card order, for the question reminder (GOO-585); set by useReminderQuestions. */
let reminderQuestions: readonly ReminderQuestion[] = [];
/** The signed-in account those questions were drawn for; null asks nothing. */
let reminderUid: string | null = null;

/** Takes every question reminder on the Lock Screen or in Notification Center down. Never rejects. */
async function dismissQuestionReminders(): Promise<void> {
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => n.request.content.categoryIdentifier === QUESTION_CATEGORY)
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
    );
  } catch (e) {
    Sentry.captureException(e, { tags: { module: 'notifications', phase: 'reminders', operation: 'dismiss', flow: 'reminderAnswer' } });
  }
}

async function scheduleNow(prefs: ReminderPrefs): Promise<boolean> {
  try {
    await runReminderSchedule(prefs, { questions: reminderQuestions, uid: reminderUid }, {
      cancel: cancelReminders,
      schedule: (request) => Notifications.scheduleNotificationAsync(request),
      // A failed lock read counts as locked, as for the widget: no question on the Lock Screen.
      appLocked: async () => (await getAppLock().catch(() => ({ enabled: true }))).enabled,
      dismissQuestions: dismissQuestionReminders,
      getAsked: getAskedQuestion,
      saveAsked: saveAskedQuestion,
      now: Date.now,
    });
    return true;
  } catch (e) {
    Sentry.captureException(e, {
      tags: { module: 'notifications', phase: 'reminders', operation: 'schedule', flow: 'reminders' },
    });
    return false;
  }
}

/**
 * Home's questions changed, or the app lock did: rebuild the reminders when the question is shown
 * in them. Nothing happens when the questions are the same, or when the question is off.
 */
export async function refreshReminderQuestions(
  questions: readonly ReminderQuestion[],
  uid: string | null,
  force = false,
): Promise<void> {
  const same = uid === reminderUid && questions.length === reminderQuestions.length
    && questions.every((q, i) => q.key === reminderQuestions[i]?.key);
  reminderQuestions = questions;
  reminderUid = uid;
  if (same && !force) return;
  const prefs = await getReminders();
  if (prefs.enabled && prefs.showQuestion) await scheduleReminders(prefs);
}

// Called on app boot to re-apply the user's saved reminder schedule.
export async function restoreScheduledReminders(): Promise<void> {
  const prefs = await getReminders();
  if (prefs.enabled) await scheduleReminders(prefs);
  // Clear any schedule left over from a previous run where reminders were on.
  else await cancelReminders();
}

/**
 * The signed-in account changed: it signed out, was deleted, or another took its place (GOO-585).
 * Nothing of the last one stays: the question reminders it was drawn for are rescheduled as plain
 * ones, any question still on the Lock Screen is taken down, and its kept answers (journal text)
 * and its question record are cleared. Never rejects.
 */
export async function clearReminderAccountState(): Promise<void> {
  reminderQuestions = [];
  reminderUid = null;
  await dismissQuestionReminders();
  await clearPendingReminderAnswers();
  await saveAskedQuestion(null);
  const prefs = await getReminders().catch(() => null);
  if (prefs?.enabled) await scheduleReminders(prefs);
}

/** Tries the kept answers again, and refreshes the journal once when any was saved (GOO-585). */
export async function retryReminderAnswers(): Promise<void> {
  if ((await retryPendingReminderAnswers()) > 0) await refreshEntries().catch(() => {});
}
