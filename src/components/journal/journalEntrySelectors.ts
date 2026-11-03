import type { ThemeColors } from '../../design-tokens/colors';
import { JournalEntry } from '../../data/model';
import { isRunningStatus } from '../../data/pipelineUtils';
import { isImportedEntry } from '../../data/entryProvenance';
import { zonedFormatter } from '../../utils/zonedFormatter';

// Built once per UTC offset (goodparts-bs5, PERF-07/PERF-10): lists format every row.
const ENTRY_DATE = zonedFormatter('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const ENTRY_TIME = zonedFormatter('en-US', { hour: 'numeric', minute: '2-digit' });

export function formatEntryDate(date?: Date): { date: string; time: string } {
  if (!date) return { date: '', time: '' };
  return { date: ENTRY_DATE(date), time: ENTRY_TIME(date) };
}

/** The date an undated import shows instead of its admission date (decision 017). */
export const IMPORTED_UNDATED_LABEL = 'Imported';

/**
 * The date an entry is shown under. A take: when it was made. An import (GOO-784, decision 017):
 * when the writing happened, by date only, since many exports carry no time and one would be
 * invented; and "Imported" when the export gave no date, never the day it was brought in.
 */
export function entryDisplayDate(entry: { createdAt?: Date; occurredAt?: Date; source?: string }): { date: string; time: string } {
  if (!isImportedEntry(entry)) return formatEntryDate(entry.createdAt);
  if (!entry.occurredAt) return { date: IMPORTED_UNDATED_LABEL, time: '' };
  return { date: formatEntryDate(entry.occurredAt).date, time: '' };
}

/** "date · time", or whichever of them is there; the date only when `withDate`. */
export function entryDateLine(fmt: { date: string; time: string }, withDate: boolean): string {
  return [withDate ? fmt.date : '', fmt.time].filter((part) => part !== '').join(' · ');
}

export function entrySnippet(entry: Pick<JournalEntry, 'analysis' | 'transcript'>): string {
  const text = entry.analysis?.summary ?? entry.transcript;
  return text.length > 120 ? text.slice(0, 120) + '...' : text;
}

/** GOO-438: palette-parameterized (the GOO-437 pattern) — the returned colour
 *  paints the badge's 10px TEXT (plus its `+'22'` tint), a text duty, so the
 *  in-flight state uses accentText, not accent (which measured 1.98:1 on the
 *  light surface). Resolving through the caller's palette also un-freezes the
 *  badge from light hues in dark mode. */
export function statusBadge(colors: ThemeColors, status: string): { label: string; color: string } {
  if (status === 'enriched') return { label: 'Complete', color: colors.success };
  if (status === 'failed') return { label: 'Failed', color: colors.error };
  // Only the known in-flight stages are "Processing" — legacy/unknown statuses
  // are terminal-but-unanalyzed, so label them neutrally.
  if (isRunningStatus(status)) return { label: 'Processing', color: colors.accentText };
  return { label: 'Saved', color: colors.textMuted };
}

/** The journal feed card's subtle, non-pill status hint (GOO-310). Completed
 *  entries are the norm, so they get no indicator — the pill on every row was
 *  clutter. Only the states that ask something of the reader surface: a failed
 *  entry (error tone) and one still processing (muted tone). `tone` is a semantic
 *  key the card maps to a theme color, so it stays correct in dark mode. */
export function entryStatusHint(
  status: string,
): { label: string; tone: 'muted' | 'error' } | null {
  if (status === 'failed') return { label: 'Needs attention', tone: 'error' };
  if (isRunningStatus(status)) return { label: 'Still processing', tone: 'muted' };
  return null;
}
