import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getReminders,
  setReminders,
  weekdayList,
  buildWeeklyTriggers,
  formatTime,
  formatReminderSummary,
  describeDefaultReminderSchedule,
  DEFAULT_REMINDERS,
  WEEKDAYS_MASK,
  WEEKENDS_MASK,
  EVERY_DAY_MASK,
  type ReminderPrefs,
} from '../reminderPreferences';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
});

describe('getReminders', () => {
  it('returns defaults when nothing stored', async () => {
    getItem.mockResolvedValue(null);
    expect(await getReminders()).toEqual(DEFAULT_REMINDERS);
  });

  it('returns stored valid prefs', async () => {
    const prefs: ReminderPrefs = { enabled: true, hour: 9, minute: 5, weekdays: WEEKENDS_MASK, showQuestion: false };
    getItem.mockResolvedValue(JSON.stringify(prefs));
    expect(await getReminders()).toEqual(prefs);
  });

  it('falls back to defaults on corrupt JSON', async () => {
    getItem.mockResolvedValue('{nope');
    expect(await getReminders()).toEqual(DEFAULT_REMINDERS);
  });

  it('falls back when parsed value is not an object', async () => {
    getItem.mockResolvedValue('5');
    expect(await getReminders()).toEqual(DEFAULT_REMINDERS);
  });

  it('clamps out-of-range and wrong-typed fields to defaults', async () => {
    getItem.mockResolvedValue(
      JSON.stringify({ enabled: 'yes', hour: 99, minute: -1, weekdays: 999 }),
    );
    expect(await getReminders()).toEqual(DEFAULT_REMINDERS);
  });

  it('truncates fractional numbers', async () => {
    getItem.mockResolvedValue(JSON.stringify({ enabled: true, hour: 8.9, minute: 30.4, weekdays: 4 }));
    expect(await getReminders()).toEqual({ enabled: true, hour: 8, minute: 30, weekdays: 4, showQuestion: false });
  });

  it('rejects non-finite numbers', async () => {
    getItem.mockResolvedValue(JSON.stringify({ enabled: true, hour: null, minute: 0, weekdays: 0 }));
    expect(await getReminders()).toEqual({ enabled: true, hour: DEFAULT_REMINDERS.hour, minute: 0, weekdays: 0, showQuestion: false });
  });
});

describe('setReminders', () => {
  it('persists the prefs as JSON', async () => {
    const prefs: ReminderPrefs = { enabled: true, hour: 7, minute: 30, weekdays: WEEKDAYS_MASK, showQuestion: false };
    await setReminders(prefs);
    expect(setItem).toHaveBeenCalledWith('goodparts:reminders', JSON.stringify(prefs));
  });
});

describe('weekdayList', () => {
  it('returns set bit indices', () => {
    expect(weekdayList(0)).toEqual([]);
    expect(weekdayList(WEEKDAYS_MASK)).toEqual([1, 2, 3, 4, 5]);
    expect(weekdayList(WEEKENDS_MASK)).toEqual([0, 6]);
    expect(weekdayList(EVERY_DAY_MASK)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe('buildWeeklyTriggers', () => {
  it('emits one 1-indexed weekday trigger per set day', () => {
    const triggers = buildWeeklyTriggers({ enabled: true, hour: 7, minute: 30, weekdays: WEEKENDS_MASK, showQuestion: false });
    expect(triggers).toEqual([
      { weekday: 1, hour: 7, minute: 30 },
      { weekday: 7, hour: 7, minute: 30 },
    ]);
  });
});

describe('formatTime', () => {
  it('formats 12-hour time with am/pm', () => {
    expect(formatTime(7, 30)).toBe('7:30am');
    expect(formatTime(0, 0)).toBe('12:00am');
    expect(formatTime(12, 5)).toBe('12:05pm');
    expect(formatTime(18, 0)).toBe('6:00pm');
  });
});

describe('formatReminderSummary', () => {
  it('reports Off when disabled', () => {
    expect(formatReminderSummary({ ...DEFAULT_REMINDERS, enabled: false })).toBe('Off');
  });

  it('summarizes weekday mornings', () => {
    expect(formatReminderSummary({ enabled: true, hour: 7, minute: 30, weekdays: WEEKDAYS_MASK, showQuestion: false })).toBe(
      'Morning · 7:30am · weekdays',
    );
  });

  it('summarizes weekend afternoons', () => {
    expect(formatReminderSummary({ enabled: true, hour: 14, minute: 0, weekdays: WEEKENDS_MASK, showQuestion: false })).toBe(
      'Afternoon · 2:00pm · weekends',
    );
  });

  it('summarizes every-day evenings', () => {
    expect(formatReminderSummary({ enabled: true, hour: 20, minute: 15, weekdays: EVERY_DAY_MASK, showQuestion: false })).toBe(
      'Evening · 8:15pm · every day',
    );
  });

  it('lists individual days', () => {
    expect(formatReminderSummary({ enabled: true, hour: 9, minute: 0, weekdays: 0b0001010, showQuestion: false })).toBe(
      'Morning · 9:00am · Mon, Wed',
    );
  });

  it('reports no days when the mask is empty', () => {
    expect(formatReminderSummary({ enabled: true, hour: 9, minute: 0, weekdays: 0, showQuestion: false })).toBe(
      'Morning · 9:00am · no days',
    );
  });
});

describe('describeDefaultReminderSchedule', () => {
  /**
   * Onboarding's Notifications row renders this, so it is the one place a user
   * is told a reminder time before they have ever opened the Settings screen.
   * It has to describe DEFAULT_REMINDERS rather than restate it.
   */
  it('describes the schedule a permission grant actually produces', () => {
    expect(describeDefaultReminderSchedule()).toBe('7:30am on weekdays');
  });

  it('stays in step with DEFAULT_REMINDERS rather than hardcoding it', () => {
    expect(describeDefaultReminderSchedule()).toBe(
      `${formatTime(DEFAULT_REMINDERS.hour, DEFAULT_REMINDERS.minute)} on weekdays`,
    );
  });
});
