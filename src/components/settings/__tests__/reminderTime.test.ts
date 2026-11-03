import { reminderTimeDate, reminderTimeOf, uses24HourClock, type LocalDateMaker } from '../reminderTime';

describe('reminderTimeDate', () => {
  it('puts the hour and minute on the given day, in local time, with no seconds', () => {
    const base = new Date(2026, 10, 3, 18, 44, 12, 345);
    const date = reminderTimeDate(7, 30, base);
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 10, 3]);
    expect([date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()]).toEqual([7, 30, 0, 0]);
    // The base is read, never changed.
    expect(base.getHours()).toBe(18);
  });

  // Copilot on #1375: on a spring-forward day the local time 02:30 does not exist, and building it
  // on that day gave 03:30.
  it('moves to the next day when the time falls in a daylight-saving gap', () => {
    // A zone whose 8 March skips 02:00-03:00, as America/New_York's did in 2026. Injected: CI's
    // runtime does not pick up a TZ change made inside a test.
    const springForward: LocalDateMaker = (year, month, day, hour, minute) =>
      new Date(year, month, day, month === 2 && day === 8 && hour === 2 ? 3 : hour, minute, 0, 0);
    const base = new Date(2026, 2, 8, 12, 0);

    const date = reminderTimeDate(2, 30, base, springForward);
    expect(reminderTimeOf(date)).toEqual({ hour: 2, minute: 30 });
    expect(date.getDate()).toBe(9);
    // A time that exists on that day stays on it.
    expect(reminderTimeDate(7, 30, base, springForward).getDate()).toBe(8);
  });

  it('defaults to today', () => {
    const date = reminderTimeDate(21, 5);
    expect(date.toDateString()).toBe(new Date().toDateString());
    expect([date.getHours(), date.getMinutes()]).toEqual([21, 5]);
  });
});

describe('reminderTimeOf', () => {
  it('reads the local hour and minute back, so a picked time round-trips', () => {
    expect(reminderTimeOf(reminderTimeDate(7, 30))).toEqual({ hour: 7, minute: 30 });
    expect(reminderTimeOf(new Date(2026, 0, 1, 0, 59))).toEqual({ hour: 0, minute: 59 });
  });
});

describe('uses24HourClock', () => {
  const format = (hourCycle: string | undefined) =>
    ({ resolvedOptions: () => ({ hourCycle }) }) as unknown as Intl.DateTimeFormat;

  it('follows the locale’s hour cycle', () => {
    expect(uses24HourClock(() => format('h23'))).toBe(true);
    expect(uses24HourClock(() => format('h24'))).toBe(true);
    expect(uses24HourClock(() => format('h12'))).toBe(false);
    expect(uses24HourClock(() => format('h11'))).toBe(false);
  });

  it('falls back to 12-hour when the hour cycle is missing or Intl throws', () => {
    expect(uses24HourClock(() => format(undefined))).toBe(false);
    expect(
      uses24HourClock(() => {
        throw new Error('no Intl');
      }),
    ).toBe(false);
  });

  it('asks the runtime by default', () => {
    expect(typeof uses24HourClock()).toBe('boolean');
  });
});
