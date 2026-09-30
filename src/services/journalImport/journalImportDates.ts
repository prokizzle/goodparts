// Reading the date an export gives an entry into the `occurredAt` the import RPC accepts: a
// full timestamp with an explicit offset, from 2000 onwards and never after admission
// (backend decision 017, GOO-620 PR 1). A date alone would be read as UTC by the server and
// shown on the previous evening west of it, so every value leaves here as a UTC instant.

import { type JournalParseWarning, warning } from './journalImportTypes';

export interface DateContext {
  readonly nowMs: number;
  readonly utcOffsetMinutes: number;
}

export interface DateReading {
  readonly occurredAt: string | null;
  readonly warnings: readonly JournalParseWarning[];
}

interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  /** Null when the value is a date only. */
  readonly time: { readonly hour: number; readonly minute: number; readonly second: number; readonly ms: number } | null;
  /** Minutes east of UTC; null when the value names no zone. Unused for epoch values. */
  readonly offsetMinutes: number | null;
  /** Set for epoch values, which are already absolute. */
  readonly epochMs?: number;
}

const EARLIEST_MS = Date.UTC(2000, 0, 1);
const MS_PER_MINUTE = 60_000;
const LOCAL_NOON_HOUR = 12;
// Epoch values below this are seconds, above it milliseconds (1e12 ms is 2001-09-09).
const EPOCH_MS_THRESHOLD = 1e12;

const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i;
// Epoch seconds (optionally fractional, "1705331400.5") or whole epoch milliseconds.
const EPOCH_PATTERN = /^\d{10}(?:\.\d+)?$|^\d{13}$/;
const TIME_SUFFIX = String.raw`(?:,?\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?)?`;
const MONTH_FIRST_PATTERN = new RegExp(
  String.raw`^(?:[a-z]+,?\s+)??([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})` + TIME_SUFFIX + '$',
  'i',
);
const DAY_FIRST_PATTERN = new RegExp(
  String.raw`^(?:[a-z]+,?\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})` + TIME_SUFFIX + '$',
  'i',
);
const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

function monthNumber(word: string): number | null {
  const lower = word.toLowerCase();
  if (lower.length < 3) return null;
  const index = MONTHS.findIndex((name) => name.startsWith(lower));
  return index === -1 ? null : index + 1;
}

function parseOffset(zone: string | undefined): number | null {
  if (zone === undefined) return null;
  if (zone.toUpperCase() === 'Z') return 0;
  const digits = zone.slice(1).replace(':', '');
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2));
  return zone.startsWith('-') ? -minutes : minutes;
}

function parseIso(raw: string): DateParts | null {
  const m = ISO_PATTERN.exec(raw);
  if (m === null) return null;
  const [, y, mo, d, h, mi, s, frac, zone] = m;
  const time =
    h === undefined
      ? null
      : {
          hour: Number(h),
          minute: Number(mi),
          second: Number(s ?? '0'),
          ms: Math.round(Number(`0.${frac ?? '0'}`) * 1000),
        };
  return { year: Number(y), month: Number(mo), day: Number(d), time, offsetMinutes: parseOffset(zone) };
}

function clockTime(
  h: string | undefined,
  mi: string | undefined,
  s: string | undefined,
  meridiem: string | undefined,
): DateParts['time'] | 'invalid' {
  if (h === undefined) return null;
  let hour = Number(h);
  if (meridiem !== undefined) {
    if (hour < 1 || hour > 12) return 'invalid';
    hour = (hour % 12) + (meridiem.toLowerCase() === 'p' ? 12 : 0);
  }
  return { hour, minute: Number(mi), second: Number(s ?? '0'), ms: 0 };
}

function parseLongForm(raw: string): DateParts | null {
  const monthFirst = MONTH_FIRST_PATTERN.exec(raw);
  const dayFirst = monthFirst === null ? DAY_FIRST_PATTERN.exec(raw) : null;
  const m = monthFirst ?? dayFirst;
  if (m === null) return null;
  const [, a, b, year, h, mi, s, meridiem] = m;
  const monthWord = monthFirst !== null ? a : b;
  const dayDigits = monthFirst !== null ? b : a;
  const month = monthNumber(monthWord as string);
  const time = clockTime(h, mi, s, meridiem);
  if (month === null || time === 'invalid') return null;
  return { year: Number(year), month, day: Number(dayDigits), time, offsetMinutes: null };
}

function parseEpoch(value: number): DateParts | null {
  if (!Number.isFinite(value)) return null;
  const epochMs = Math.abs(value) >= EPOCH_MS_THRESHOLD ? value : value * 1000;
  return { year: 0, month: 0, day: 0, time: null, offsetMinutes: 0, epochMs };
}

function parseParts(raw: unknown): DateParts | null {
  if (typeof raw === 'number') return parseEpoch(raw);
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (EPOCH_PATTERN.test(text)) return parseEpoch(Number(text));
  return parseIso(text) ?? parseLongForm(text);
}

/** Wall-clock parts in the given offset → UTC ms, or null when the calendar/clock is impossible. */
function toUtcMs(parts: DateParts, offsetMinutes: number): number | null {
  const time = parts.time ?? { hour: LOCAL_NOON_HOUR, minute: 0, second: 0, ms: 0 };
  if (time.hour > 23 || time.minute > 59 || time.second > 59) return null;
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, time.hour, time.minute, time.second, time.ms);
  const check = new Date(wall);
  if (check.getUTCMonth() !== parts.month - 1 || check.getUTCDate() !== parts.day) return null;
  return wall - offsetMinutes * MS_PER_MINUTE;
}

/**
 * True when `raw` reads as a calendar date, in or out of the importable range. A bare epoch
 * number does not count: in prose a line of ten digits is far likelier a phone or account
 * number than a timestamp, so only structured columns (`readOccurredAt`) read epochs.
 */
export function isCalendarDate(raw: string): boolean {
  const text = raw.trim();
  if (EPOCH_PATTERN.test(text)) return false;
  const parts = parseIso(text) ?? parseLongForm(text);
  return parts !== null && toUtcMs(parts, 0) !== null;
}

function resolveInstant(parts: DateParts, ctx: DateContext): { ms: number | null; assumed: JournalParseWarning[] } {
  if (parts.epochMs !== undefined) return { ms: parts.epochMs, assumed: [] };
  if (parts.offsetMinutes !== null) return { ms: toUtcMs(parts, parts.offsetMinutes), assumed: [] };
  // One offset for every date: the device's today. Across a DST change a zone-less time lands
  // an hour off, which can move a late-night entry to the neighbouring day. Date-only values
  // sit at noon, so they never change day.
  const ms = toUtcMs(parts, ctx.utcOffsetMinutes);
  if (parts.time !== null) {
    return { ms, assumed: [warning('timezone_assumed', 'No time zone given; read at the device offset.')] };
  }
  const assumed = [warning('time_assumed', 'Date only; placed at local noon.')];
  if (ms === null) return { ms, assumed };
  // Noon today can still be ahead of now. Keep today's date rather than refuse it as future.
  const midnight = ms - LOCAL_NOON_HOUR * 60 * MS_PER_MINUTE;
  return { ms: ms > ctx.nowMs && midnight <= ctx.nowMs ? ctx.nowMs : ms, assumed };
}

/**
 * Read an export's date value. Absent or blank → undated, no warning. Unreadable → undated with
 * `date_unparseable`. Before 2000 or after `nowMs` → undated with `date_out_of_range`, because
 * the import RPC would refuse the whole batch over one such entry.
 */
export function readOccurredAt(raw: unknown, ctx: DateContext): DateReading {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return { occurredAt: null, warnings: [] };
  }
  const unparseable = {
    occurredAt: null,
    warnings: [warning('date_unparseable', 'The date could not be read; kept as undated.')],
  };
  const parts = parseParts(raw);
  if (parts === null) return unparseable;
  const { ms, assumed } = resolveInstant(parts, ctx);
  if (ms === null) return unparseable;
  if (ms < EARLIEST_MS || ms > ctx.nowMs) {
    return {
      occurredAt: null,
      warnings: [warning('date_out_of_range', 'The date is before 2000 or in the future; kept as undated.')],
    };
  }
  return { occurredAt: new Date(ms).toISOString(), warnings: assumed };
}
