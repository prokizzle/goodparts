import AsyncStorage from '@react-native-async-storage/async-storage';

const REMINDERS_KEY = 'goodparts:reminders';

export interface ReminderPrefs {
  enabled: boolean;
  hour: number; // 0-23
  minute: number; // 0-59
  weekdays: number; // bitmask, bit i set => day i scheduled (0=Sun .. 6=Sat)
  /** Show home's question in the next reminder, with a typed answer (GOO-585). Off by default. */
  showQuestion: boolean;
}

// Bit i corresponds to JS Date.getDay() (0=Sunday). Expo's weekly trigger wants
// 1=Sunday..7=Saturday, so buildWeeklyTriggers shifts by +1.
export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAYS_MASK = 0b0111110; // Mon-Fri (62)
export const WEEKENDS_MASK = 0b1000001; // Sat+Sun (65)
export const EVERY_DAY_MASK = 0b1111111; // all seven (127)

export const DEFAULT_REMINDERS: ReminderPrefs = {
  enabled: false,
  hour: 7,
  minute: 30,
  weekdays: WEEKDAYS_MASK,
  showQuestion: false,
};

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const n = Math.trunc(v);
  if (n < min || n > max) return fallback;
  return n;
}

export async function getReminders(): Promise<ReminderPrefs> {
  const raw = await AsyncStorage.getItem(REMINDERS_KEY);
  if (!raw) return { ...DEFAULT_REMINDERS };
  try {
    const parsed: unknown = JSON.parse(raw);
    const obj = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    return {
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_REMINDERS.enabled,
      hour: clampInt(obj.hour, 0, 23, DEFAULT_REMINDERS.hour),
      minute: clampInt(obj.minute, 0, 59, DEFAULT_REMINDERS.minute),
      weekdays: clampInt(obj.weekdays, 0, EVERY_DAY_MASK, DEFAULT_REMINDERS.weekdays),
      showQuestion: obj.showQuestion === true,
    };
  } catch {
    return { ...DEFAULT_REMINDERS };
  }
}

export async function setReminders(prefs: ReminderPrefs): Promise<void> {
  await AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(prefs));
}

// Bit indices (0=Sun..6=Sat) that are set in the mask.
export function weekdayList(mask: number): number[] {
  const days: number[] = [];
  for (let i = 0; i < 7; i++) {
    if (mask & (1 << i)) days.push(i);
  }
  return days;
}

// Expo expects one weekly trigger per day; weekday is 1-indexed (1=Sunday).
export function buildWeeklyTriggers(prefs: ReminderPrefs): { weekday: number; hour: number; minute: number }[] {
  return weekdayList(prefs.weekdays).map((d) => ({ weekday: d + 1, hour: prefs.hour, minute: prefs.minute }));
}

export function formatTime(hour: number, minute: number): string {
  const ampm = hour < 12 ? 'am' : 'pm';
  const h12 = hour % 12 || 12;
  return `${h12}:${String(minute).padStart(2, '0')}${ampm}`;
}

function partOfDay(hour: number): string {
  if (hour < 12) return 'Morning';
  if (hour < 17) return 'Afternoon';
  return 'Evening';
}

function formatDays(mask: number): string {
  if (mask === EVERY_DAY_MASK) return 'every day';
  if (mask === WEEKDAYS_MASK) return 'weekdays';
  if (mask === WEEKENDS_MASK) return 'weekends';
  const list = weekdayList(mask);
  if (list.length === 0) return 'no days';
  return list.map((d) => WEEKDAY_LABELS[d]).join(', ');
}

// Drives the settings-row subtitle, e.g. "Morning · 7:30am · weekdays".
export function formatReminderSummary(prefs: ReminderPrefs): string {
  if (!prefs.enabled) return 'Off';
  return `${partOfDay(prefs.hour)} · ${formatTime(prefs.hour, prefs.minute)} · ${formatDays(prefs.weekdays)}`;
}

/**
 * The schedule a user gets by granting the notification permission during
 * onboarding, in prose — e.g. "7:30am on weekdays".
 *
 * Derived rather than written into the copy so the promise cannot drift from
 * DEFAULT_REMINDERS. Onboarding is the one place we tell someone a time before
 * they have seen the Settings screen, so it has to be the real one.
 */
export function describeDefaultReminderSchedule(): string {
  return `${formatTime(DEFAULT_REMINDERS.hour, DEFAULT_REMINDERS.minute)} on ${formatDays(
    DEFAULT_REMINDERS.weekdays,
  )}`;
}
