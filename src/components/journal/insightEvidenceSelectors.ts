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

const SPAN_DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
const SPAN_DATE_WITH_YEAR: Intl.DateTimeFormatOptions = { ...SPAN_DATE, year: 'numeric' };

/**
 * How much the insight rests on, as one line: "From 5 entries · Jul 6 – Oct 6" (GOO-1007). The
 * span runs from the earliest cited entry to the latest, in the reader's own calendar as the rows
 * below it are; one date when they all fall on one day, and years only when the span crosses one.
 * A trend drawn from three months reads differently from one drawn from three days, and this makes
 * that visible before the rows are read. Empty when the insight cites nothing.
 */
export function evidenceSpan(evidence: readonly InsightEvidenceEntry[]): string {
  if (evidence.length === 0) return '';
  const count = `From ${evidence.length} ${evidence.length === 1 ? 'entry' : 'entries'}`;
  const times = evidence
    .map((entry) => entry.createdAt?.getTime())
    .filter((ms): ms is number => ms !== undefined && !Number.isNaN(ms));
  if (times.length === 0) return count;
  const first = new Date(Math.min(...times));
  const last = new Date(Math.max(...times));
  const options = first.getFullYear() === last.getFullYear() ? SPAN_DATE : SPAN_DATE_WITH_YEAR;
  const from = first.toLocaleDateString('en-US', options);
  const to = last.toLocaleDateString('en-US', options);
  return `${count} · ${from === to ? from : `${from} – ${to}`}`;
}
