/**
 * "How this part has been" on part detail (GOO-603, GOO-617): the stances a part was met with
 * earlier, and lately, as words. Built on the read, from the appearances part detail already
 * loads, so it ships as an OTA with no migration (Nick, 2026-10-25).
 *
 * The rules Nick set:
 * - Entries only. Visits are not counted.
 * - "Lately" is the latest calendar month that holds a stance. "Earlier" is every stance-bearing
 *   month before it.
 * - One entry counts once, in the entry's own month. Re-analysing an entry adds `entry_parts` rows
 *   (reconcile_part_v2 always inserts; the table has no unique key), each with its own
 *   `created_at`, so an August take re-analysed in October would otherwise read as "Lately (Oct)".
 *   An entry is dated by when it was written: `occurredAt` for an import (`writtenAt`), otherwise
 *   the entry's own `created_at` (`entryCreatedAt`, goodparts-izw), and failing that its EARLIEST
 *   link, which is the analysis that ran minutes after the take. A worker older than goodparts-izw
 *   sends no `entryCreatedAt`, so the fallback stays. Its stance is the latest recognised one,
 *   since the latest analysis is the current reading of that entry.
 * - An undated import has no month, so it counts toward neither row.
 * - Nothing below PART_ARC_DENSITY, and nothing when every stance falls in one month, since there
 *   is no "earlier" to set against "lately".
 *
 * No aggregate, ever (partStanceLabel, GOO-377): each row lists the distinct stances in the order
 * they first appeared. It never counts them, never ranks them and never says "mostly". When lately
 * holds exactly the stances earlier did, the row says "as before" rather than repeating them.
 */
import { isImportedEntry, writtenAt, type WrittenAppearance } from '../../data/entryProvenance';
import { timestampMs } from '../../supabase/entryFindingsMapper';
import { partStanceLabel } from '../partStanceLabel';
import { isPartArcEligible } from './partDensityGate';

export interface StanceAppearance extends WrittenAppearance {
  /** The entry the appearance links; a re-analysed entry has several links. */
  readonly entryId: string;
  /** The raw server stance; partStanceLabel decides whether it is one of the five. */
  readonly stance: string | null;
  /** `entries.created_at`, the same on every link of one entry; absent from an older worker. */
  readonly entryCreatedAt?: string;
}

/** When the entry was written: an import by `occurredAt`, a take by the entry, else by this link. */
const entryWrittenAt = (a: StanceAppearance): number | null =>
  (isImportedEntry(a) ? null : timestampMs(a.entryCreatedAt)) ?? writtenAt(a);

export const PART_MONTH_SUMMARY_COPY = {
  title: 'How this part has been',
  earlier: 'Earlier',
  lately: 'Lately',
  asBefore: 'as before',
} as const;

export interface PartMonthSummaryRow {
  /** "Earlier (Aug–Sep)" or "Lately (Oct)". */
  readonly label: string;
  /** "blended, observing", or "observing, as before". */
  readonly stances: string;
}

export interface PartMonthSummary {
  readonly earlier: PartMonthSummaryRow;
  readonly lately: PartMonthSummaryRow;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** A calendar month in the phone's own time zone, as one sortable number. */
const monthIndex = (ms: number): number => {
  const d = new Date(ms);
  return d.getFullYear() * 12 + d.getMonth();
};

/** "Oct", or "Oct 2026" when the summary crosses a year. */
const monthName = (index: number, withYear: boolean): string => {
  const name = MONTHS[index % 12] as string;
  return withYear ? `${name} ${Math.floor(index / 12)}` : name;
};

const range = (first: number, last: number, withYear: boolean): string =>
  first === last ? monthName(first, withYear) : `${monthName(first, withYear)}–${monthName(last, withYear)}`;

/** The distinct labels, in the order they first appear. Never counted. */
const distinct = (labels: readonly string[]): string[] => [...new Set(labels)];

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((label) => b.includes(label));

interface DatedEntry {
  readonly at: number;
  readonly label: string | null;
}

/**
 * One row per entry: dated by its earliest date (`entryWrittenAt`, the same on every link when the
 * read carries the entry's own), with the stance of its latest link that carries a recognised one.
 * Undated links drop out.
 */
function entriesOnce(appearances: readonly StanceAppearance[]): DatedEntry[] {
  // Ties on the entry's date (every link of one entry: an import's occurredAt, or a take's entry
  // created_at once the read carries it) fall to the link's own created_at, so the latest analysis
  // still comes last whatever order the links were loaded in.
  const links = appearances
    .map((a) => ({ entryId: a.entryId, at: entryWrittenAt(a), linkAt: timestampMs(a.createdAt) ?? 0, label: partStanceLabel(a.stance) }))
    .filter((a): a is { entryId: string; at: number; linkAt: number; label: string | null } => a.at !== null)
    .sort((x, y) => x.at - y.at || x.linkAt - y.linkAt);
  const byEntry = new Map<string, { at: number; label: string | null }>();
  for (const link of links) {
    const seen = byEntry.get(link.entryId);
    if (!seen) byEntry.set(link.entryId, { at: link.at, label: link.label });
    else if (link.label !== null) byEntry.set(link.entryId, { at: seen.at, label: link.label });
  }
  return [...byEntry.values()];
}

/**
 * The summary to show, or null when the card shows nothing at all. `cap` is the load limit the
 * appearances were read with.
 */
export function partMonthSummary(appearances: readonly StanceAppearance[], cap: number): PartMonthSummary | null {
  // Fail closed at the cap. The read keeps the newest `cap` links, so it can drop a re-analysed
  // entry's original link and keep the later one, which would date the entry to the later month.
  // No current part is near the cap. goodparts-izw puts `entries.created_at` on every link, which
  // fixes the dating, but the guard stays: a worker older than it still sends links only, and at
  // the cap the read can also have dropped whole earlier entries, so "Earlier" would be short.
  if (appearances.length >= cap) return null;
  const dated = entriesOnce(appearances);

  const stanced = dated.filter((a): a is { at: number; label: string } => a.label !== null);
  const eligible = isPartArcEligible({
    appearances: dated.length,
    stanceAppearances: stanced.length,
    monthsSpanned: new Set(dated.map((a) => monthIndex(a.at))).size,
  });
  if (!eligible) return null;

  // Eligibility needs five stances, so `stanced` is never empty here.
  const latelyMonth = monthIndex((stanced[stanced.length - 1] as { at: number }).at);
  const earlier = stanced.filter((a) => monthIndex(a.at) < latelyMonth);
  if (earlier.length === 0) return null;
  const lately = stanced.filter((a) => monthIndex(a.at) === latelyMonth);

  const firstMonth = monthIndex((earlier[0] as { at: number }).at);
  const lastEarlierMonth = monthIndex((earlier[earlier.length - 1] as { at: number }).at);
  const withYear = Math.floor(firstMonth / 12) !== Math.floor(latelyMonth / 12);

  const earlierLabels = distinct(earlier.map((a) => a.label));
  const latelyLabels = distinct(lately.map((a) => a.label));
  const latelyStances = sameSet(earlierLabels, latelyLabels)
    ? `${latelyLabels.join(', ')}, ${PART_MONTH_SUMMARY_COPY.asBefore}`
    : latelyLabels.join(', ');

  return {
    earlier: {
      label: `${PART_MONTH_SUMMARY_COPY.earlier} (${range(firstMonth, lastEarlierMonth, withYear)})`,
      stances: earlierLabels.join(', '),
    },
    lately: {
      label: `${PART_MONTH_SUMMARY_COPY.lately} (${monthName(latelyMonth, withYear)})`,
      stances: latelyStances,
    },
  };
}
