import type { SystemEdge } from '../../supabase/systemEdgesMapper';
import type { KeyedLoadView } from '../../hooks/useKeyedLoad';
import { formatEntryDate } from '../journal/journalEntrySelectors';

export const SYSTEM_COPY = {
  title: 'In your system',
  emptyTitle: 'Not enough yet',
  emptyBody: 'As you journal, connections between your parts may become clearer.',
  dismiss: 'That’s not right',
  dismissError: 'Couldn’t save that correction. The connection is back. Please try again.',
} as const;

/** Only the evaluated supportive type reaches this presentation layer (backend decision 028). */
export function systemRows(view: KeyedLoadView<SystemEdge[]>, dismissed: readonly string[], partId?: string) {
  if (view.status !== 'ready') return [];
  const edges = view.value.filter(edge => !dismissed.includes(edge.id) &&
    (!partId || edge.source.id === partId || edge.target.id === partId));
  return (partId ? edges.slice(0, 3) : edges).map(edge => {
    const entries = [...new Map(edge.entries.map(entry => [entry.id, entry])).values()];
    const unsettled = edge.source.role.trim().toUpperCase() === 'UNKNOWN' || edge.target.role.trim().toUpperCase() === 'UNKNOWN';
    return {
      id: edge.id,
      group: 'Showing up together',
      sentence: unsettled
        ? `${edge.source.name} and ${edge.target.name} seem to show up together.`
        : `${edge.source.name} seems to support ${edge.target.name}.`,
      count: `Seen in ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`,
      entries: entries.map(entry => ({
        id: entry.id,
        label: Number.isNaN(Date.parse(entry.createdAt))
          ? 'Open entry' : `Open entry from ${formatEntryDate(new Date(entry.createdAt)).date}`,
        route: { pathname: '/entry/[id]' as const, params: { id: entry.id } },
      })),
    };
  });
}

/** Synchronously remount account-local loads and corrections when either scope changes. */
export function systemScopeKey(enabled: boolean, accountKey: string | null, partId?: string): string | null {
  return enabled && accountKey ? `${accountKey}:${partId ?? 'system'}` : null;
}

/** A failed or empty read has one fail-safe view; part detail never stands empty. */
export function systemSectionView(rowCount: number, failed: boolean, partId?: string) {
  const empty = rowCount === 0 && !failed;
  return { hidden: empty && !!partId, empty: empty && !partId,
    heading: partId ? SYSTEM_COPY.title : 'Showing up together', error: failed ? SYSTEM_COPY.dismissError : null };
}
