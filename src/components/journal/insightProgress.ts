import { INSIGHT_ELIGIBILITY } from '../../data/insight-eligibility';

/**
 * The Insights tab's empty state before the first insight (GOO-1007).
 *
 * The worker writes no insight until the account passes its cold-start bar (isEligible in
 * backend/worker/src/stages/insight-gate.ts): enough enriched takes, on enough distinct UTC days,
 * with the first and last day far enough apart. The thresholds come from the generated copy of
 * that bar, so the counts shown here cannot drift from what the worker checks.
 *
 * Computed from the entries the store already holds, with the worker's predicate: status
 * 'enriched' and source 'take' (imports never count, GOO-620), each dated by
 * coalesce(occurred_at, created_at) as a UTC calendar day.
 */

/** The entry fields the bar reads. FSEntry and JournalEntry both satisfy it. */
export interface ProgressEntry {
  status: string;
  source?: string;
  createdAt?: Date;
  occurredAt?: Date;
}

export type InsightProgress =
  /** Past the bar: the worker is looking, and has found nothing that passes its evidence gate. */
  | { kind: 'eligible' }
  /** Below the bar on what is loaded, but older pages or unclassifiable rows could change that. */
  | { kind: 'unknown' }
  | { kind: 'building'; takes: number; distinctDays: number; spanDays: number };

const DAY_MS = 86_400_000;

/** Days since the epoch of the date's UTC calendar day, or null for a missing or invalid date. */
function utcDay(date: Date | undefined): number | null {
  const ms = date?.getTime();
  return ms === undefined || Number.isNaN(ms) ? null : Math.floor(ms / DAY_MS);
}

/**
 * Where the account stands against the bar.
 *
 * Every count only grows as older entries load, so a loaded set that passes is eligible however
 * many pages remain. One that falls short is only known short when nothing is left unloaded and
 * every enriched row could be classified; otherwise it is `unknown`, and the screen shows a
 * neutral line with no counts, since the account may already be past the bar.
 */
export function insightProgress(entries: readonly ProgressEntry[], hasMoreEntries: boolean): InsightProgress {
  const days = new Set<number>();
  let takes = 0;
  let unclassified = false;
  for (const entry of entries) {
    if (entry.status !== 'enriched' || entry.source === 'import') continue;
    const day = utcDay(entry.occurredAt ?? entry.createdAt);
    if (entry.source !== 'take' || day === null) {
      unclassified = true;
      continue;
    }
    takes += 1;
    days.add(day);
  }
  const spanDays = days.size > 0 ? Math.max(...days) - Math.min(...days) : 0;
  const { minTakes, minDistinctDays, minSpanDays } = INSIGHT_ELIGIBILITY;
  if (takes >= minTakes && days.size >= minDistinctDays && spanDays >= minSpanDays) return { kind: 'eligible' };
  if (hasMoreEntries || unclassified) return { kind: 'unknown' };
  return { kind: 'building', takes, distinctDays: days.size, spanDays };
}

const BUILDING_TEXT = 'Patterns show up once you’ve journaled on a few different days.';
const ELIGIBLE_TEXT = 'Looking for patterns across your entries. Nothing stands out yet.';
/** For 'unknown': the account may already be past the bar, so this claims nothing about progress. */
const UNKNOWN_TEXT = 'Patterns show up as your entries build up across different days.';

/**
 * The empty state's copy: one calm line, and under it the counts toward each bar. A met count is
 * capped at its bar ("6 of 6", never "9 of 6"); the span shows only while it is still short.
 */
export function insightEmptyCopy(progress: InsightProgress): { text: string; detail?: string } {
  if (progress.kind === 'eligible') return { text: ELIGIBLE_TEXT };
  if (progress.kind === 'unknown') return { text: UNKNOWN_TEXT };
  const { minTakes, minDistinctDays, minSpanDays } = INSIGHT_ELIGIBILITY;
  const counts = [
    `${Math.min(progress.takes, minTakes)} of ${minTakes} entries`,
    `${Math.min(progress.distinctDays, minDistinctDays)} of ${minDistinctDays} days`,
  ];
  if (progress.spanDays < minSpanDays) counts.push(`${progress.spanDays} of ${minSpanDays} days spanned`);
  return { text: BUILDING_TEXT, detail: counts.join(' · ') };
}
