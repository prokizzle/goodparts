import type { NotificationRequestInput } from 'expo-notifications';
import { planReminders, type AskedQuestion, type ReminderQuestion } from './questionReminder';
import type { ReminderPrefs } from './reminderPreferences';

/**
 * One rebuild of the reminders (GOO-585), apart from expo-notifications so it can be tested:
 * notifications.ts passes the real calls. Cancels what is scheduled, then schedules the plan.
 *
 * The app lock on (or unreadable, which counts as on) also takes any question reminder already on
 * the Lock Screen down: cancelling only reaches the pending ones, and a delivered question would
 * stay readable with its Answer. Its kept answers are not touched.
 *
 * The question record is written only when the plan set it, never by a plan that only stands in
 * (a cold launch before the account is read, the lock on), so the last question shown is not
 * asked again.
 */
export interface SchedulerDeps {
  cancel: () => Promise<void>;
  schedule: (request: NotificationRequestInput) => Promise<unknown>;
  /** True when the app lock is on, or cannot be read. */
  appLocked: () => Promise<boolean>;
  dismissQuestions: () => Promise<void>;
  getAsked: () => Promise<AskedQuestion | null>;
  saveAsked: (asked: AskedQuestion | null) => Promise<void>;
  now: () => number;
}

export interface ReminderQuestionState {
  questions: readonly ReminderQuestion[];
  uid: string | null;
}

/** Rebuilds the reminders. Rejects only when a schedule call does; the caller reports it. */
export async function runReminderSchedule(prefs: ReminderPrefs, state: ReminderQuestionState, deps: SchedulerDeps): Promise<void> {
  await deps.cancel();
  const appLocked = await deps.appLocked();
  if (appLocked) await deps.dismissQuestions();
  if (!prefs.enabled) return;
  const lastAsked = prefs.showQuestion ? await deps.getAsked() : null;
  const plan = planReminders({
    prefs, nowMs: deps.now(), candidates: state.questions, lastAsked, appLocked, uid: state.uid,
  });
  await Promise.all(plan.requests.map((request) => deps.schedule(request)));
  if (prefs.showQuestion && plan.asked !== undefined) await deps.saveAsked(plan.asked);
}
