import type { SystemEdge } from '../../supabase/systemEdgesMapper';
import type { KeyedLoadView } from '../../hooks/useKeyedLoad';
import { formatEntryDate } from '../journal/journalEntrySelectors';
import { SYSTEM_HANDOFF_COPY, SYSTEM_HANDOFF_COPY_REVIEWED } from '../../data/systemHandoffCopy';
import { SYSTEM_BOTH_SIDES_COPY_REVIEWED } from '../../data/systemBothSidesCopy';
import { systemHandoff, type VisitRoute } from './systemHandoffs';
import { bothSidesNeeded, bothSidesRoute, type BothSidesRoute } from './bothSidesSequence';

export const SYSTEM_COPY = {
  title: 'In your system',
  emptyTitle: 'Not enough yet',
  emptyBody: 'As you journal, connections between your parts may become clearer.',
  dismiss: 'That’s not right',
  dismissError: 'Couldn’t save that correction. The connection is back. Please try again.',
} as const;

const TOGETHER_GROUP = 'Showing up together';
/** Group order on screen: what shows up together, then what pulls apart (GOO-979). */
const GROUP_ORDER: readonly string[] = [TOGETHER_GROUP, SYSTEM_HANDOFF_COPY.polarizedGroup];

/**
 * The row's action, by ids only (GOO-979): a protector-first Visit, or both sides for a polarized
 * pair once the both-sides screen's own copy is reviewed as well.
 */
function rowVisit(
  edge: SystemEdge,
  reviewed: boolean,
  bothSidesReviewed: boolean,
): { label: string; route: VisitRoute | BothSidesRoute } | null {
  const handoff = systemHandoff(edge, reviewed);
  if (handoff?.kind === 'protector_first') return { label: handoff.action, route: handoff.route };
  if (handoff?.kind === 'both_sides' && bothSidesNeeded(reviewed, bothSidesReviewed)) {
    return { label: handoff.action, route: bothSidesRoute(handoff.edgeId) };
  }
  return null;
}

function rowText(edge: SystemEdge): { group: string; sentence: string } {
  if (edge.type === 'polarized') {
    return {
      group: SYSTEM_HANDOFF_COPY.polarizedGroup,
      sentence: SYSTEM_HANDOFF_COPY.polarizedSentence(edge.source.name, edge.target.name),
    };
  }
  const unsettled = edge.source.role.trim().toUpperCase() === 'UNKNOWN' || edge.target.role.trim().toUpperCase() === 'UNKNOWN';
  return {
    group: TOGETHER_GROUP,
    sentence: unsettled
      ? `${edge.source.name} and ${edge.target.name} seem to show up together.`
      : `${edge.source.name} seems to support ${edge.target.name}.`,
  };
}

/**
 * Only evaluated types reach this layer (backend decision 028). Polarized rows wait for their copy
 * review (GOO-955), so until then the view shows supportive edges alone.
 */
export function systemRows(
  view: KeyedLoadView<SystemEdge[]>,
  dismissed: readonly string[],
  partId?: string,
  reviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED,
  bothSidesReviewed: boolean = SYSTEM_BOTH_SIDES_COPY_REVIEWED,
) {
  if (view.status !== 'ready') return [];
  const edges = view.value.filter(edge => !dismissed.includes(edge.id) &&
    (reviewed || edge.type === 'supportive') &&
    (!partId || edge.source.id === partId || edge.target.id === partId));
  return (partId ? edges.slice(0, 3) : edges).map(edge => {
    const entries = [...new Map(edge.entries.map(entry => [entry.id, entry])).values()];
    return {
      id: edge.id,
      ...rowText(edge),
      visit: rowVisit(edge, reviewed, bothSidesReviewed),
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

/**
 * A failed or empty read has one fail-safe view; part detail never stands empty. Part detail heads
 * the section with its title; the system screen heads each group instead (systemGroups).
 */
export function systemSectionView(rowCount: number, failed: boolean, partId?: string) {
  const empty = rowCount === 0 && !failed;
  return { hidden: empty && !!partId, empty: empty && !partId,
    heading: partId ? SYSTEM_COPY.title : null, error: failed ? SYSTEM_COPY.dismissError : null };
}

/** Rows under their group headings, in GROUP_ORDER, keeping row order within a group. Empty groups drop. */
export function systemGroups<Row extends { group: string }>(rows: readonly Row[]): { heading: string; rows: Row[] }[] {
  return GROUP_ORDER
    .map(heading => ({ heading, rows: rows.filter(row => row.group === heading) }))
    .filter(group => group.rows.length > 0);
}

/** The system screen always heads its groups; part detail, under its one title, only when both show. */
export function systemGroupHeadsShown(groupCount: number, partId?: string): boolean {
  return !partId || groupCount > 1;
}
