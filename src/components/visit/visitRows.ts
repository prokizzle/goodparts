/**
 * The recent Visits on part detail (GOO-609): how one row reads, and the list with a Visit saved
 * just now merged in.
 *
 * NO AGGREGATE. Each row is one Visit: its date, the prompt, the stance as a label and the note in
 * the user's own words. Nothing here counts, averages or summarises Visits (GOO-377, decision 018),
 * and a stance outside the five words shows no chip at all (partStanceLabel).
 *
 * Pure. The date is formatted in the device's time zone by formatEntryDate, as the quote rows on
 * the same screen are.
 */

import { UNBLENDING_PROMPTS } from '../../data/unblendingPrompts';
import type { PartVisitRow } from '../../supabase/journal';
import { formatEntryDate } from '../journal/journalEntrySelectors';
import { partStanceLabel } from '../partStanceLabel';
import { VISIT_COPY, VISIT_LABELS } from './visitCopy';

/** The most part detail shows. There is no "see all" in v1. */
export const RECENT_VISITS_LIMIT = 5;

export interface VisitRowView {
  key: string;
  dateLabel: string;
  /** Null for a prompt the library no longer has: its id stays on the Visits that used it. */
  promptTitle: string | null;
  stanceLabel: string | null;
  note: string | null;
  /** The row is one accessibility element, so this reads everything it shows. */
  accessibilityLabel: string;
}

export function visitRowView(row: PartVisitRow): VisitRowView {
  const date = visitDateLabel(row.completedAt);
  const promptTitle = UNBLENDING_PROMPTS.find((p) => p.id === row.promptId)?.title ?? null;
  const stanceLabel = partStanceLabel(row.stance);
  const note = row.note || null;
  const spoken = [
    VISIT_LABELS.rowLead(date),
    promptTitle === null ? null : VISIT_LABELS.rowPrompt(promptTitle),
    stanceLabel === null ? null : VISIT_LABELS.rowStance(stanceLabel),
    note === null ? null : VISIT_LABELS.rowNote(note),
  ];
  return {
    key: row.id,
    dateLabel: date ?? VISIT_COPY.undated,
    promptTitle,
    stanceLabel,
    note,
    accessibilityLabel: spoken.filter((s): s is string => s !== null).join(' '),
  };
}

/**
 * The list with `saved` merged in, so the section shows a Visit the screen just saved without
 * reloading. Ordered as list_visits orders and capped as it is; a row with the saved id is
 * replaced, not repeated, since a retry can get back a Visit the list already holds.
 */
export function withSavedVisit(
  rows: readonly PartVisitRow[],
  saved: PartVisitRow,
  limit: number = RECENT_VISITS_LIMIT,
): PartVisitRow[] {
  return [saved, ...rows.filter((r) => r.id !== saved.id)].sort(newestFirst).slice(0, limit);
}

function visitDateLabel(completedAt: string): string | null {
  const ms = Date.parse(completedAt);
  return Number.isNaN(ms) ? null : formatEntryDate(new Date(ms)).date;
}

/**
 * list_visits' order: completed_at descending, then id. A uuid's lower-case text sorts as its
 * bytes do, as Postgres orders it, and the ids here are unique because the merge replaces a match.
 */
function newestFirst(a: PartVisitRow, b: PartVisitRow): number {
  return Date.parse(b.completedAt) - Date.parse(a.completedAt) || (a.id < b.id ? -1 : 1);
}
