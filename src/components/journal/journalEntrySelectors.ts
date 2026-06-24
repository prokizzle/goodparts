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
