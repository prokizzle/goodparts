import { Colors } from '../../design-tokens/colors';
import { JournalEntry } from '../../data/model';
import { isRunningStatus } from '../../data/pipelineUtils';

export function formatEntryDate(date?: Date): { date: string; time: string } {
  if (!date) return { date: '', time: '' };
  return {
    date: date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
  };
}

export function entrySnippet(entry: Pick<JournalEntry, 'analysis' | 'transcript'>): string {
  const text = entry.analysis?.summary ?? entry.transcript;
  return text.length > 120 ? text.slice(0, 120) + '...' : text;
}

export function statusBadge(status: string): { label: string; color: string } {
  if (status === 'enriched') return { label: 'Complete', color: Colors.success };
  if (status === 'failed') return { label: 'Failed', color: Colors.error };
  // Only the known in-flight stages are "Processing" — legacy/unknown statuses
  // are terminal-but-unanalyzed, so label them neutrally.
  if (isRunningStatus(status)) return { label: 'Processing', color: Colors.accent };
  return { label: 'Saved', color: Colors.textMuted };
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
