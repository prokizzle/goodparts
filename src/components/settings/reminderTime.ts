/**
 * The reminder's hour and minute as the Date a native time picker takes, and back (goodparts-3vp).
 *
 * Both @expo/ui pickers read and report the time in the device's local zone: SwiftUI's DatePicker
 * through an ISO string, Compose's TimePickerDialog through epoch milliseconds read into a local
 * Calendar. So the conversion works in local time on both sides, and the date part is ignored.
 */

export interface ReminderTime {
  hour: number;
  minute: number;
}

/** Days tried after `base`'s: a daylight-saving gap is one day long, so the next day has the time. */
const TRANSPORT_DAYS_TRIED = 3;

/**
 * The hour and minute as a local Date, seconds and milliseconds cleared, on `base`'s day or the
 * first day after it where that time exists. On a spring-forward day 02:30 does not exist and
 * would normalize to 03:30, so both pickers would open on, and Android could save, the wrong
 * hour. Only the hour and minute are read back, so the day carries no meaning.
 */
/** Builds a local Date; a test passes one that simulates a daylight-saving gap. */
export type LocalDateMaker = (year: number, month: number, day: number, hour: number, minute: number) => Date;

const localDate: LocalDateMaker = (year, month, day, hour, minute) => new Date(year, month, day, hour, minute, 0, 0);

export function reminderTimeDate(
  hour: number,
  minute: number,
  base: Date = new Date(),
  makeDate: LocalDateMaker = localDate,
): Date {
  const onDay = (offset: number) => makeDate(base.getFullYear(), base.getMonth(), base.getDate() + offset, hour, minute);
  let date = onDay(0);
  for (let day = 1; day < TRANSPORT_DAYS_TRIED && (date.getHours() !== hour || date.getMinutes() !== minute); day++) {
    date = onDay(day);
  }
  return date;
}

/** The local hour and minute a picker reported. */
export function reminderTimeOf(date: Date): ReminderTime {
  return { hour: date.getHours(), minute: date.getMinutes() };
}

/**
 * Whether the locale writes times on a 24-hour clock, for the Android dialog, which does not read
 * the system setting itself. Without an answer it falls back to 12-hour, as formatTime shows.
 */
export function uses24HourClock(makeFormat: () => Intl.DateTimeFormat = () => new Intl.DateTimeFormat(undefined, { hour: 'numeric' })): boolean {
  try {
    const cycle = makeFormat().resolvedOptions().hourCycle;
    return cycle === 'h23' || cycle === 'h24';
  } catch {
    return false;
  }
}

/** What the platform ReminderTimePicker files take. */
export interface ReminderTimePickerProps {
  hour: number;
  minute: number;
  onChange: (time: ReminderTime) => void;
}

/** The picker's accessible name, the same on both platforms. */
export const REMINDER_TIME_LABEL = 'Reminder time';
