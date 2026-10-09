/**
 * A Visit opened from a system edge (GOO-979). Pure.
 *
 * The route carries ids only (systemHandoffs.ts VisitRoute), so the Visit re-reads the edge and
 * takes the opener and the guarded part from that read. Until the read lands, after it fails, or
 * when the edge is gone (dismissed, merged, no longer evidenced), the Visit is a plain Visit: no
 * opener, no offer afterwards.
 */

import { SYSTEM_HANDOFF_COPY_REVIEWED } from '../../data/systemHandoffCopy';
import type { KeyedLoadView } from '../../hooks/useKeyedLoad';
import type { SystemEdge } from '../../supabase/systemEdgesMapper';
import { systemHandoff, type SystemHandoff } from '../system/systemHandoffs';

export type ProtectorFirstHandoff = Extract<SystemHandoff, { kind: 'protector_first' }>;

/** Whether the Visit reads the edge at all: opened from one, with the handoff copy reviewed. */
export function visitHandoffNeeded(
  edgeId: string | undefined,
  reviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED,
): boolean {
  return reviewed && !!edgeId;
}

/** The protector-first handoff for the part being visited, or null for a plain Visit. */
export function visitHandoffFrom(
  view: KeyedLoadView<SystemEdge[]>,
  partId: string,
  edgeId: string | undefined,
  reviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED,
): ProtectorFirstHandoff | null {
  if (view.status !== 'ready' || !edgeId) return null;
  const edge = view.value.find(candidate => candidate.id === edgeId);
  const handoff = edge ? systemHandoff(edge, reviewed) : null;
  return handoff?.kind === 'protector_first' && handoff.protector.id === partId ? handoff : null;
}
