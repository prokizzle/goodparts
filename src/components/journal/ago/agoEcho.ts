import { DAY_MS } from '../selectors/dates';
import { isImportedEntry } from '../../../data/entryProvenance';

/**
 * Ago (GOO-766): home echoes one of the user's own past entries back on its calendar anniversary,
 * a month, three months or a year after it was written, on the day or earlier the same week.
 * Pure: the matcher, the pick and the date ranges home reads candidates from. The read is in
 * supabase/journalEntryFeed.ts (loadEntriesWrittenIn), the session state in hooks/useAgoEcho.ts.
 *
 * Decision 018: the card returns the user's words, never a count, streak or score. Nothing here
 * counts entries or appearances.
 */

export type AgoSpan = 'year' | 'threeMonths' | 'month';

/** Longest first: when two entries match equally, the longer echo wins. */
export const AGO_SPANS: readonly { span: AgoSpan; months: number }[] = [
  { span: 'year', months: 12 },
  { span: 'threeMonths', months: 3 },
  { span: 'month', months: 1 },
];

/** "This week": an anniversary today or on one of the six days before it. */
export const AGO_WEEK_DAYS = 7;

/** Days added to each end of a read range, so month-end clamping never drops a match. */
const RANGE_MARGIN_DAYS = 3;

/** Only finished entries are echoed (decision 002 keeps unfinished ones out of the loop). */
const ECHOED_STATUS = 'enriched';

export const AGO_UNTITLED_LABEL = 'Untitled entry';

export interface AgoCandidate {
  id: string;
  status: string;
  createdAt?: Date;
  occurredAt?: Date;
  source?: string;
  deletingAt?: Date;
  title?: string;
  analysis?: { summary?: string };
  parts?: readonly { name: string }[];
}

export interface AgoEcho {
  entryId: string;
  span: AgoSpan;
  /** True on the anniversary itself, false earlier in the week. */
  onTheDay: boolean;
  /** The entry's title, else its summary, else AGO_UNTITLED_LABEL. */
  label: string;
  /** The first part detected in the entry, capitalised, or null when none was. */
  partName: string | null;
}

/** A local calendar day. `m` is 0-based, as Date's month is. */
export interface LocalDay {
  y: number;
  m: number;
  d: number;
}

/** `date`'s local day moved by `months`, clamped to the end of a shorter month (Jan 31 + 1 → Feb 28). */
export function addMonthsClamped(date: Date, months: number): LocalDay {
  const total = date.getFullYear() * 12 + date.getMonth() + months;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  const lastDay = new Date(y, m + 1, 0).getDate();
  return { y, m, d: Math.min(date.getDate(), lastDay) };
}

/** A day number for calendar arithmetic, free of daylight-saving hours. */
const dayNumber = ({ y, m, d }: LocalDay) => Math.round(Date.UTC(y, m, d) / DAY_MS);
const localDayOf = (date: Date): LocalDay => ({ y: date.getFullYear(), m: date.getMonth(), d: date.getDate() });

/** The span whose anniversary of `written` falls today or in the six days before, and how long ago. */
export function agoAnniversary(written: Date, now: Date): { span: AgoSpan; daysSince: number } | null {
  const today = dayNumber(localDayOf(now));
  for (const { span, months } of AGO_SPANS) {
    const daysSince = today - dayNumber(addMonthsClamped(written, months));
    if (daysSince >= 0 && daysSince < AGO_WEEK_DAYS) return { span, daysSince };
  }
  return null;
}

/** When the words were written: an import's own date, a take's recording time (GOO-620). */
export function writtenAt(entry: AgoCandidate): Date | null {
  if (isImportedEntry(entry) && entry.occurredAt) return entry.occurredAt;
  return entry.createdAt ?? null;
}

const firstText = (...values: (string | undefined)[]) => values.map((v) => v?.trim()).find((v) => !!v);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Match {
  entry: AgoCandidate;
  written: Date;
  span: AgoSpan;
  daysSince: number;
}

const spanRank = (span: AgoSpan) => AGO_SPANS.findIndex((s) => s.span === span);

/** Today before earlier this week, then the longer span, then the later entry. */
function better(a: Match, b: Match): boolean {
  if (a.daysSince !== b.daysSince) return a.daysSince < b.daysSince;
  if (a.span !== b.span) return spanRank(a.span) < spanRank(b.span);
  return a.written > b.written;
}

/** The one echo home shows, or null: silent when no finished entry has an anniversary this week. */
export function pickAgoEcho(entries: readonly AgoCandidate[], now: Date): AgoEcho | null {
  let best: Match | null = null;
  for (const entry of entries) {
    if (entry.status !== ECHOED_STATUS || entry.deletingAt) continue;
    const written = writtenAt(entry);
    if (!written) continue;
    const match = agoAnniversary(written, now);
    if (!match) continue;
    const candidate = { entry, written, ...match };
    if (!best || better(candidate, best)) best = candidate;
  }
  if (!best) return null;
  const part = best.entry.parts?.map((p) => p.name.trim()).find((name) => name.length > 0);
  return {
    entryId: best.entry.id,
    span: best.span,
    onTheDay: best.daysSince === 0,
    label: firstText(best.entry.title, best.entry.analysis?.summary) ?? AGO_UNTITLED_LABEL,
    partName: part ? capitalize(part) : null,
  };
}

const midnight = ({ y, m, d }: LocalDay, plusDays: number) => new Date(y, m, d + plusDays);

/**
 * The written-at ranges to read candidates from, one per span, each from local midnight to local
 * midnight. They are wider than the matches by RANGE_MARGIN_DAYS at each end; pickAgoEcho decides.
 */
export function agoQueryRanges(now: Date): { from: Date; to: Date }[] {
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (AGO_WEEK_DAYS - 1));
  return AGO_SPANS.map(({ months }) => ({
    from: midnight(addMonthsClamped(weekStart, -months), -RANGE_MARGIN_DAYS),
    to: midnight(addMonthsClamped(now, -months), 1 + RANGE_MARGIN_DAYS),
  }));
}
