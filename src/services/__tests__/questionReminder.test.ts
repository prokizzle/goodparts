jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

import {
  QUESTION_ANSWER_ACTION,
  QUESTION_CATEGORY,
  QUESTION_REMINDER_HORIZON_DAYS,
  QUESTION_WEEKDAY_WEEKS,
  chooseReminderQuestion,
  nextReminderSlots,
  planReminders,
  questionCategoryActions,
  reminderQuestionFrom,
  type ReminderQuestion,
} from '../questionReminder';
import { REMINDER_KIND } from '../notificationConstants';
import type { ReminderPrefs } from '../reminderPreferences';

// Local wall-clock times: reminders follow the device's calendar.
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

// Friday 16 October 2026, 09:00. Weekdays at 07:30.
const NOW = at(2026, 10, 16, 9);
const PREFS: ReminderPrefs = { enabled: true, hour: 7, minute: 30, weekdays: 0b0111110, showQuestion: true };

const question = (key: string, over: Partial<ReminderQuestion> = {}): ReminderQuestion => ({
  key, text: `What does ${key} want you to know?`, promptId: `p-${key}`, subject: null, ...over,
});

describe('reminderQuestionFrom', () => {
  it('takes a server prompt with its id, and the day’s pick with its subject', () => {
    expect(reminderQuestionFrom({ id: 's1', text: 'Server question?', subject: null })).toEqual({
      key: 's1|Server question?', text: 'Server question?', promptId: 's1', subject: null,
    });
    expect(reminderQuestionFrom({ id: null, text: 'Daily?', subject: { kind: 'part', id: 'p9' } })).toEqual({
      key: 'part:p9|Daily?', text: 'Daily?', promptId: null, subject: { kind: 'part', id: 'p9' },
    });
    expect(reminderQuestionFrom({ id: null, text: 'Free?', subject: null }).key).toBe('daily|Free?');
  });
});

describe('nextReminderSlots', () => {
  it('lists every chosen weekday at the chosen time within a week, soonest first, after now', () => {
    const slots = nextReminderSlots(PREFS, NOW);
    expect(slots[0]).toBe(at(2026, 10, 19, 7, 30)); // today's 07:30 has passed; Monday is next
    expect(slots).toHaveLength(5);
    expect(slots.every((s) => s > NOW && s <= NOW + QUESTION_REMINDER_HORIZON_DAYS * 86_400_000)).toBe(true);
  });

  it('includes later today when the time has not come yet, and nothing for no days', () => {
    expect(nextReminderSlots(PREFS, at(2026, 10, 16, 6))[0]).toBe(at(2026, 10, 16, 7, 30));
    expect(nextReminderSlots({ ...PREFS, weekdays: 0 }, NOW)).toEqual([]);
  });
});

describe('chooseReminderQuestion', () => {
  const candidates = [question('a'), question('b')];

  it('asks the first question when none has been asked', () => {
    expect(chooseReminderQuestion(candidates, null, NOW)?.key).toBe('a');
  });

  it('never asks the same question twice in a row: one already shown is passed over', () => {
    const shown = { key: 'a', atMs: NOW - 1000, firedKey: null };
    expect(chooseReminderQuestion(candidates, shown, NOW)?.key).toBe('b');
    expect(chooseReminderQuestion([question('a')], shown, NOW)).toBeNull();
  });

  it('may ask again a question that was scheduled but has not been shown yet', () => {
    const pending = { key: 'a', atMs: NOW + 1000, firedKey: null };
    expect(chooseReminderQuestion(candidates, pending, NOW)?.key).toBe('a');
    const pendingAfterShown = { key: 'b', atMs: NOW + 1000, firedKey: 'a' };
    expect(chooseReminderQuestion(candidates, pendingAfterShown, NOW)?.key).toBe('b');
  });
});

describe('planReminders', () => {
  const plan = (over: Partial<Parameters<typeof planReminders>[0]> = {}) =>
    planReminders({ prefs: PREFS, nowMs: NOW, candidates: [question('a')], lastAsked: null, appLocked: false, uid: 'uid-a', ...over });
  const weekly = (r: { trigger: unknown }) => (r.trigger as { type: string }).type === 'weekly';

  it('keeps the weekly reminders exactly as before when the question is off', () => {
    const p = plan({ prefs: { ...PREFS, showQuestion: false } });
    expect(p.asked).toBeUndefined();
    expect(p.requests).toHaveLength(5);
    expect(p.requests.every(weekly)).toBe(true);
    expect(p.requests[0].trigger).toMatchObject({ type: 'weekly', weekday: 2, hour: 7, minute: 30 });
    expect(JSON.stringify(p.requests)).not.toContain('What does');
  });

  it('schedules nothing while reminders are off, or for no chosen days', () => {
    expect(plan({ prefs: { ...PREFS, enabled: false } }).requests).toEqual([]);
    expect(plan({ prefs: { ...PREFS, weekdays: 0 } })).toEqual({ requests: [] });
  });

  it('dates only the next reminder, with the question and its answer, for the account it was drawn for', () => {
    const p = plan();
    const [first] = p.requests;
    expect(first.content).toMatchObject({
      title: 'A moment with your parts',
      body: 'What does a want you to know?',
      categoryIdentifier: QUESTION_CATEGORY,
      data: { kind: REMINDER_KIND, answer: { promptId: 'p-a', subject: null, uid: 'uid-a' } },
    });
    expect(first.trigger).toMatchObject({ type: 'date', date: at(2026, 10, 19, 7, 30), channelId: 'default' });
    expect(p.asked).toEqual({ key: 'a', atMs: at(2026, 10, 19, 7, 30), firedKey: null });
    expect(p.requests.slice(1).every((r) => !('categoryIdentifier' in r.content))).toBe(true);
  });

  it('keeps every other weekday repeating for good, so reminders never stop when the app is not opened', () => {
    const p = plan();
    const repeating = p.requests.filter(weekly).map((r) => (r.trigger as { weekday: number }).weekday);
    expect(repeating).toEqual([3, 4, 5, 6]); // Tue to Fri; Monday carries the question
  });

  it('dates the question weekday’s later reminders by the calendar, half a year of them', () => {
    const dated = plan().requests.slice(1).filter((r) => !weekly(r));
    expect(dated).toHaveLength(QUESTION_WEEKDAY_WEEKS);
    expect((dated[0].trigger as { date: number }).date).toBe(at(2026, 10, 26, 7, 30));
    // Across the end of daylight saving (in zones that have it) the hour stays 07:30.
    for (const r of dated) {
      const d = new Date((r.trigger as { date: number }).date);
      expect([d.getDay(), d.getHours(), d.getMinutes()]).toEqual([1, 7, 30]);
    }
    expect(dated.every((r) => r.content.body === 'Take a breath and check in with how you’re feeling.')).toBe(true);
  });

  it('shows no question and offers no answer while the app lock is on, or with no account, and leaves the record', () => {
    for (const p of [plan({ appLocked: true }), plan({ uid: null })]) {
      expect(JSON.stringify(p.requests)).not.toContain('What does');
      expect(p.requests.every(weekly)).toBe(true);
      expect('asked' in p).toBe(false); // a stand-in plan: the stored record stays as it is
    }
  });

  it('sends the plain weekly reminders when there is no question to ask, and remembers what was shown', () => {
    const shown = { key: 'a', atMs: NOW - 1000, firedKey: null };
    const p = plan({ lastAsked: shown });
    expect(p.requests.every(weekly)).toBe(true);
    expect(p.asked).toEqual({ key: null, atMs: NOW, firedKey: 'a' });
    const next = plan({ nowMs: NOW + 1, lastAsked: p.asked });
    expect(JSON.stringify(next.requests)).not.toContain('What does');
  });
});

describe('questionCategoryActions', () => {
  const action = (open: boolean) => [{
    identifier: QUESTION_ANSWER_ACTION,
    buttonTitle: 'Answer',
    textInput: { submitButtonTitle: 'Save', placeholder: 'Type your answer' },
    options: { opensAppToForeground: open, isAuthenticationRequired: true },
  }];

  it('saves a typed answer in place on Android, where a killed app still gets it through the task', () => {
    expect(questionCategoryActions('android')).toEqual(action(false));
  });

  it('opens the app for it on iOS, where a killed app is not guaranteed to receive it in the background', () => {
    expect(questionCategoryActions('ios')).toEqual(action(true));
  });
});
