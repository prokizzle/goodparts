// The fall-back week is what this file is about. Jest copies process.env into its sandbox, so a TZ
// set here never reaches Node's clock: run it as `TZ=America/New_York npx jest questionReminderDst`
// to see the US case. Every test holds in any zone; the 7-day gap check runs where it falls back.

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

import { nextReminderSlots, planReminders, type ReminderQuestion } from '../questionReminder';
import type { ReminderPrefs } from '../reminderPreferences';

const question: ReminderQuestion = { key: 'a', text: 'What does a want you to know?', promptId: 'p-a', subject: null };

describe('the US fall-back week (GOO-585 review)', () => {
  // Sunday 2026-10-25 09:05 New York time; the clocks fall back on Sunday 2026-11-01.
  const NOW = new Date(2026, 9, 25, 9, 5).getTime();
  const SUNDAYS: ReminderPrefs = { enabled: true, hour: 9, minute: 0, weekdays: 0b0000001, showQuestion: true };

  const fallsBack = new Date(2026, 10, 1, 9, 0).getTimezoneOffset() > new Date(NOW).getTimezoneOffset();

  it('finds next Sunday’s 09:00 by the calendar', () => {
    const [next] = nextReminderSlots(SUNDAYS, NOW);
    const at = new Date(next);
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()]).toEqual([2026, 10, 1, 9, 0]);
  });

  (fallsBack ? it : it.skip)('finds it although, across the fall back, it is more than seven days of milliseconds away', () => {
    const [next] = nextReminderSlots(SUNDAYS, NOW);
    expect(next - NOW).toBeGreaterThan(7 * 86_400_000);
  });

  it('schedules the question and keeps Sundays coming', () => {
    const plan = planReminders({ prefs: SUNDAYS, nowMs: NOW, candidates: [question], lastAsked: null, appLocked: false, uid: 'uid-a' });
    expect(plan.requests.length).toBeGreaterThan(1);
    expect(plan.requests[0].content.body).toBe(question.text);
  });
});

describe('a plan never leaves nothing scheduled (GOO-585 review)', () => {
  it('schedules at least one reminder for every choice of days, time, lock, account and question', () => {
    const nows = [new Date(2026, 9, 25, 9, 5), new Date(2026, 10, 1, 1, 30), new Date(2026, 2, 8, 2, 30), new Date(2026, 11, 31, 23, 59)];
    for (let weekdays = 1; weekdays < 128; weekdays++) {
      for (const [hour, minute] of [[0, 0], [1, 30], [9, 0], [23, 55]]) {
        for (const now of nows) {
          for (const appLocked of [false, true]) {
            for (const uid of ['uid-a', null]) {
              for (const showQuestion of [true, false]) {
                const prefs: ReminderPrefs = { enabled: true, hour, minute, weekdays, showQuestion };
                const plan = planReminders({ prefs, nowMs: now.getTime(), candidates: [question], lastAsked: null, appLocked, uid });
                expect(plan.requests.length).toBeGreaterThanOrEqual(1);
              }
            }
          }
        }
      }
    }
  });
});
