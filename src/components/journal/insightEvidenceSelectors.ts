import type { InsightEvidenceEntry } from '../../data/model';
import { formatEntryDate } from './journalEntrySelectors';

/** Longer than a row can show without pushing the evidence list past the insight itself. */
const MAX_LABEL = 80;

function firstNonEmpty(...values: (string | undefined)[]): string | undefined {
  for (const v of values) {
    const trimmed = v?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

/**
 * What to show on an evidence row.
 *
 * Falls through title → summary → a fixed label rather than ever rendering blank: a cited
 * entry may predate analysis or have failed it, and an empty row would read as a bug in
 * the one place the app is trying to show its work.
 */
export function evidenceLabel(entry: InsightEvidenceEntry): string {
  const text = firstNonEmpty(entry.title, entry.summary);
  if (!text) return 'Untitled entry';
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL)}...` : text;
}

/** The date under an evidence row — the "when" is most of why the echo lands. */
export function evidenceCaption(entry: InsightEvidenceEntry): string {
  return formatEntryDate(entry.createdAt).date;
}
