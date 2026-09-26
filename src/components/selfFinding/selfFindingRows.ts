/**
 * The recent practices on the self-finding screen (GOO-706): a date and, when one was chosen, the
 * word the practice closed with.
 *
 * NO AGGREGATE. Each row is one practice. Nothing here counts, totals or strings practices into a
 * streak (decision 018), and the note stays out: the list is a quiet reminder, not a record to
 * read back.
 *
 * Pure. The date is formatted in the device's time zone by formatEntryDate, as a part Visit's is.
 */

import type { SelfFindingVisitRow } from '../../supabase/journal';
import { formatEntryDate } from '../journal/journalEntrySelectors';
import { SELF_FINDING_COPY, SELF_FINDING_LABELS } from './selfFindingCopy';
import { selfFindingLabelWord } from './selfFindingDraft';

/** The most the screen shows. There is no "see all". */
export const RECENT_SELF_FINDING_LIMIT = 5;

export interface SelfFindingRowView {
  key: string;
  dateLabel: string;
  /** Null when none was chosen, or for a word the app no longer offers. */
  word: string | null;
  /** The row is one accessibility element, so this reads everything it shows. */
  accessibilityLabel: string;
}

export function selfFindingRowView(row: SelfFindingVisitRow): SelfFindingRowView {
  const ms = Date.parse(row.completedAt);
  const date = Number.isNaN(ms) ? null : formatEntryDate(new Date(ms)).date;
  const word = selfFindingLabelWord(row.label);
  return {
    key: row.id,
    dateLabel: date ?? SELF_FINDING_COPY.undated,
    word,
    accessibilityLabel: word === null
      ? SELF_FINDING_LABELS.rowLead(date)
      : `${SELF_FINDING_LABELS.rowLead(date)} ${SELF_FINDING_LABELS.rowWord(word)}`,
  };
}
