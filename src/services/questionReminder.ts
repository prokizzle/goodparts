import type { NotificationAction, NotificationRequestInput, SchedulableTriggerInputTypes } from 'expo-notifications';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import { ANDROID_NOTIFICATION_CHANNEL, REMINDER_KIND, buildReminderRequest } from './notificationConstants';
import { buildWeeklyTriggers, weekdayList, type ReminderPrefs } from './reminderPreferences';

/**
 * Answer the app's question from the reminder (GOO-585, Nick's option A, 2026-10-16). Pure: what
 * gets scheduled. The scheduling, the category and the answer handling are in notifications.ts and
 * reminderAnswer.ts.
 *
 * Opt-in (ReminderPrefs.showQuestion, off by default): the next reminder shows home's lead question
 * and offers a typed answer (saved in place on Android; on iOS the app opens to save it); every
 * later one is the plain reminder. The question never leaves the
 * phone: it is a local notification. Off, the reminders are exactly the weekly ones they were.
 *
 * With the question on, the reminders stay weekly and repeat for good; only the next reminder is
 * dated, carrying the question. Its weekday's later reminders are dated too (QUESTION_WEEKDAY_WEEKS
 * of them), since a repeating reminder on that day would arrive beside the question. The plan is
 * rebuilt whenever the app is opened, the question changes or the settings do. A question already
 * shown is not asked again on the next reminder (never twice in a row). With the app lock on, or
 * no account signed in, no question is shown and no answer is offered: the lock guards what is in
 * the journal, and the question is drawn from it. The question carries the account it was drawn
 * for, so its answer is never saved into another.
 */

const DATE_TRIGGER = 'date' as SchedulableTriggerInputTypes.DATE;

/** The notification category whose one action is the typed answer. */
export const QUESTION_CATEGORY = 'goodparts-question';
export const QUESTION_ANSWER_ACTION = 'answer';

/** How many days ahead the next reminder is looked for: a week on holds every chosen weekday. */
export const QUESTION_REMINDER_HORIZON_DAYS = 7;

/**
 * Dated plain reminders on the question's weekday after it. Half a year, so a person who does not
 * open the app keeps that day's reminder that long; every other day repeats weekly for good. Well
 * inside iOS's 64 pending notifications (6 weekly + 1 question + 26).
 */
export const QUESTION_WEEKDAY_WEEKS = 26;


export interface ReminderQuestion {
  /** Who and what is asked: a question changes key when its prompt or its words change. */
  key: string;
  text: string;
  /** The server prompt the answer retires, or null for the day's pick. */
  promptId: string | null;
  subject: ReflectSubjectRef | null;
}

/** The question scheduled last, and the one shown before it, so neither is asked twice in a row. */
export interface AskedQuestion {
  /** Null when the last plan asked nothing. */
  key: string | null;
  atMs: number;
  /** The last question already shown, if any. */
  firedKey: string | null;
}

/** The data a question reminder carries for its answer. Local only; never sent anywhere. */
export interface ReminderAnswerTarget {
  promptId: string | null;
  subject: ReflectSubjectRef | null;
  /** The account the question was drawn for: the answer is saved into that account or nowhere. */
  uid: string;
}

/** A home prompt option as a reminder question. */
export function reminderQuestionFrom(option: { id: string | null; text: string; subject: ReflectSubjectRef | null }): ReminderQuestion {
  const who = option.id ?? (option.subject ? `${option.subject.kind}:${option.subject.id}` : 'daily');
  return { key: `${who}|${option.text}`, text: option.text, promptId: option.id, subject: option.subject };
}

/**
 * Every chosen weekday at the chosen local time over the next week (today through the same weekday
 * a week on), after `nowMs`, soonest first. Bounded by calendar days, never by milliseconds: a
 * week that falls back an hour is longer than seven days of them.
 */
export function nextReminderSlots(prefs: ReminderPrefs, nowMs: number): number[] {
  const days = new Set(weekdayList(prefs.weekdays));
  const now = new Date(nowMs);
  const slots: number[] = [];
  for (let offset = 0; offset <= QUESTION_REMINDER_HORIZON_DAYS; offset++) {
    const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, prefs.hour, prefs.minute);
    const t = slot.getTime();
    if (days.has(slot.getDay()) && t > nowMs) slots.push(t);
  }
  return slots;
}

/** The question already shown: the last one, if its reminder has fired, else the one before. */
function shownKey(lastAsked: AskedQuestion | null, nowMs: number): string | null {
  if (!lastAsked) return null;
  return lastAsked.key !== null && lastAsked.atMs <= nowMs ? lastAsked.key : lastAsked.firedKey;
}

/** The first candidate that is not the question shown last, or null. */
export function chooseReminderQuestion(
  candidates: readonly ReminderQuestion[],
  lastAsked: AskedQuestion | null,
  nowMs: number,
): ReminderQuestion | null {
  const shown = shownKey(lastAsked, nowMs);
  return candidates.find((q) => q.key !== shown) ?? null;
}

const PLAIN_CONTENT = buildReminderRequest({ weekday: 1, hour: 0, minute: 0 }).content;

const dated = (atMs: number, content: NotificationRequestInput['content']): NotificationRequestInput => ({
  content,
  trigger: { type: DATE_TRIGGER, date: atMs, channelId: ANDROID_NOTIFICATION_CHANNEL.id },
});

export interface ReminderPlanInput {
  prefs: ReminderPrefs;
  nowMs: number;
  /** Home's record-answerable options, in card order, as reminder questions. */
  candidates: readonly ReminderQuestion[];
  lastAsked: AskedQuestion | null;
  appLocked: boolean;
  /** The signed-in account the questions were drawn for; null asks nothing. */
  uid: string | null;
}

/**
 * What to schedule, and the question record to keep for the next plan. `asked` is absent for a
 * plan that only stands in until a question can be asked (no account read yet on a cold launch,
 * the app lock on, no slot): the stored record is left as it is, so the last question shown is
 * still not asked again. Account cleanup clears it on its own.
 */
export function planReminders(input: ReminderPlanInput): { requests: NotificationRequestInput[]; asked?: AskedQuestion | null } {
  const { prefs, nowMs, candidates, lastAsked, appLocked, uid } = input;
  if (!prefs.enabled) return { requests: [] };
  const weekly = buildWeeklyTriggers(prefs);
  const allWeekly = weekly.map(buildReminderRequest);
  if (!prefs.showQuestion) return { requests: allWeekly };
  const [slot] = nextReminderSlots(prefs, nowMs);
  // No slot is no question, never no reminders: the caller has already cancelled the old ones.
  if (slot === undefined || appLocked || uid === null) return { requests: allWeekly };
  const firedKey = shownKey(lastAsked, nowMs);
  const chosen = chooseReminderQuestion(candidates, lastAsked, nowMs);
  if (!chosen) return { requests: allWeekly, asked: { key: null, atMs: nowMs, firedKey } };
  const answer: ReminderAnswerTarget = { promptId: chosen.promptId, subject: chosen.subject, uid };
  const question = dated(slot, {
    title: PLAIN_CONTENT.title,
    body: chosen.text,
    categoryIdentifier: QUESTION_CATEGORY,
    data: { kind: REMINDER_KIND, answer },
  });
  // Expo counts weekdays 1 = Sunday; Date.getDay 0 = Sunday.
  const questionWeekday = new Date(slot).getDay() + 1;
  const otherDays = weekly.filter((t) => t.weekday !== questionWeekday).map(buildReminderRequest);
  // By the calendar, not by adding milliseconds, so a daylight-saving change keeps the hour.
  const at = new Date(slot);
  const laterSameDay = Array.from({ length: QUESTION_WEEKDAY_WEEKS }, (_, i) =>
    dated(new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7 * (i + 1), prefs.hour, prefs.minute).getTime(), PLAIN_CONTENT));
  return { requests: [question, ...otherDays, ...laterSameDay], asked: { key: chosen.key, atMs: slot, firedKey } };
}

/**
 * The question category's one action: a typed answer.
 *
 * Android saves it without opening the app: a reply to a killed app reaches the registered task
 * (notifications.ts). iOS opens the app for it. With `opensAppToForeground: false` a reply to a
 * killed app is not guaranteed to reach JS: expo-notifications 57 documents that the response
 * listeners are not triggered then (Notifications.types `opensAppToForeground`), and its iOS
 * EmitterModule calls the system's completion handler as soon as it has emitted, so a background
 * launch may be suspended before JS reads the response or finishes the send. Opening the app runs
 * the existing response handling, behind the app lock.
 */
export function questionCategoryActions(platform: 'ios' | 'android' | string): NotificationAction[] {
  return [{
    identifier: QUESTION_ANSWER_ACTION,
    buttonTitle: 'Answer',
    textInput: { submitButtonTitle: 'Save', placeholder: 'Type your answer' },
    // iOS only: the keychain session is readable only after the first unlock, and asking for the
    // unlock also keeps a locked phone's answer box away from whoever is holding it.
    options: { opensAppToForeground: platform === 'ios', isAuthenticationRequired: true },
  }];
}
