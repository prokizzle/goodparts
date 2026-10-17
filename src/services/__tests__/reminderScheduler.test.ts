jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

import { runReminderSchedule, type SchedulerDeps } from '../reminderScheduler';
import type { ReminderPrefs } from '../reminderPreferences';
import type { AskedQuestion, ReminderQuestion } from '../questionReminder';

const NOW = new Date(2026, 9, 16, 9).getTime();
const PREFS: ReminderPrefs = { enabled: true, hour: 7, minute: 30, weekdays: 0b0111110, showQuestion: true };
const Q: ReminderQuestion = { key: 'a', text: 'What does a want you to know?', promptId: 'p-a', subject: null };
const SHOWN: AskedQuestion = { key: 'a', atMs: NOW - 1000, firedKey: null };

function deps(over: Partial<SchedulerDeps> = {}): SchedulerDeps & Record<keyof SchedulerDeps, jest.Mock> {
  return {
    cancel: jest.fn(async () => {}),
    schedule: jest.fn(async () => 'id'),
    appLocked: jest.fn(async () => false),
    dismissQuestions: jest.fn(async () => {}),
    getAsked: jest.fn(async () => SHOWN),
    saveAsked: jest.fn(async () => {}),
    now: () => NOW,
    ...over,
  } as SchedulerDeps & Record<keyof SchedulerDeps, jest.Mock>;
}

describe('runReminderSchedule (GOO-585 review)', () => {
  it('a cold launch before the account is read schedules plain reminders and leaves the question record alone', async () => {
    const d = deps();
    await runReminderSchedule(PREFS, { questions: [], uid: null }, d);
    expect(d.cancel).toHaveBeenCalled();
    expect(d.schedule).toHaveBeenCalledTimes(5);
    expect(d.saveAsked).not.toHaveBeenCalled();
    // Then the account arrives: the question shown last is still passed over.
    const next = deps();
    await runReminderSchedule(PREFS, { questions: [Q], uid: 'uid-a' }, next);
    expect(JSON.stringify(next.schedule.mock.calls)).not.toContain('What does a');
    expect(next.saveAsked).toHaveBeenCalledWith({ key: null, atMs: NOW, firedKey: 'a' });
  });

  it('records the question it asks', async () => {
    const d = deps({ getAsked: jest.fn(async () => null) });
    await runReminderSchedule(PREFS, { questions: [Q], uid: 'uid-a' }, d);
    expect(d.saveAsked).toHaveBeenCalledWith(expect.objectContaining({ key: 'a' }));
    expect(d.dismissQuestions).not.toHaveBeenCalled();
  });

  it('takes a delivered question off the Lock Screen when the app lock is on, and keeps the record', async () => {
    const d = deps({ appLocked: jest.fn(async () => true) });
    await runReminderSchedule(PREFS, { questions: [Q], uid: 'uid-a' }, d);
    expect(d.dismissQuestions).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(d.schedule.mock.calls)).not.toContain('What does a');
    expect(d.saveAsked).not.toHaveBeenCalled();
  });

  it('takes it down too with the question setting off, or reminders off', async () => {
    for (const prefs of [{ ...PREFS, showQuestion: false }, { ...PREFS, enabled: false }]) {
      const d = deps({ appLocked: jest.fn(async () => true) });
      await runReminderSchedule(prefs, { questions: [Q], uid: 'uid-a' }, d);
      expect(d.dismissQuestions).toHaveBeenCalledTimes(1);
      expect(d.saveAsked).not.toHaveBeenCalled();
    }
  });

  it('schedules nothing while reminders are off', async () => {
    const d = deps();
    await runReminderSchedule({ ...PREFS, enabled: false }, { questions: [Q], uid: 'uid-a' }, d);
    expect(d.cancel).toHaveBeenCalled();
    expect(d.schedule).not.toHaveBeenCalled();
  });

  it('rejects when scheduling fails, for the caller to report', async () => {
    const d = deps({ schedule: jest.fn(async () => { throw new Error('limit'); }) });
    await expect(runReminderSchedule(PREFS, { questions: [Q], uid: 'uid-a' }, d)).rejects.toThrow('limit');
  });
});
