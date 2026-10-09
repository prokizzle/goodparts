/**
 * The both-sides screen for a polarized pair (GOO-979). Pure.
 *
 * The route carries the edge id only, like the protector-first Visit (systemHandoffs.ts
 * VisitRoute), so the screen re-reads the edge and takes both names from that read. Each side is
 * heard in turn, one prompt per step with Next, then a closing reflection prompt with Done. Every
 * prompt is read-only: there is no input and nothing on the screen saves (owner decision,
 * 2026-10-08; a saved note waits for GOO-1045).
 *
 * The screen needs two reviews: the prompts (SYSTEM_HANDOFF_COPY_REVIEWED) and its own title,
 * Next and Done (SYSTEM_BOTH_SIDES_COPY_REVIEWED). Until both, it offers nothing.
 */

import { SYSTEM_HANDOFF_COPY_REVIEWED } from '../../data/systemHandoffCopy';
import { SYSTEM_BOTH_SIDES_COPY, SYSTEM_BOTH_SIDES_COPY_REVIEWED } from '../../data/systemBothSidesCopy';
import type { KeyedLoadView } from '../../hooks/useKeyedLoad';
import type { SystemEdge } from '../../supabase/systemEdgesMapper';
import { bothSidesSteps, systemHandoff, type BothSidesStep } from './systemHandoffs';

export interface BothSidesRoute { pathname: '/both-sides/[edgeId]'; params: { edgeId: string } }

export const bothSidesRoute = (edgeId: string): BothSidesRoute =>
  ({ pathname: '/both-sides/[edgeId]', params: { edgeId } });

/** Whether both-sides shows at all: its prompts and its own copy both reviewed. */
export function bothSidesNeeded(
  handoffReviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED,
  copyReviewed: boolean = SYSTEM_BOTH_SIDES_COPY_REVIEWED,
): boolean {
  return handoffReviewed && copyReviewed;
}

/** The steps for the polarized edge `edgeId`, or null while loading, after a failed read, or when it is gone. */
export function bothSidesFrom(
  view: KeyedLoadView<SystemEdge[]>,
  edgeId: string,
  handoffReviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED,
  copyReviewed: boolean = SYSTEM_BOTH_SIDES_COPY_REVIEWED,
): BothSidesStep[] | null {
  if (!bothSidesNeeded(handoffReviewed, copyReviewed) || view.status !== 'ready') return null;
  const edge = view.value.find(candidate => candidate.id === edgeId);
  const handoff = edge ? systemHandoff(edge, handoffReviewed) : null;
  return handoff?.kind === 'both_sides' ? bothSidesSteps(...handoff.sides) : null;
}

/** One step on screen, and its forward action: Next, or Done on the last. */
export function bothSidesStepView(steps: readonly BothSidesStep[], index: number) {
  const at = Math.min(Math.max(index, 0), steps.length - 1);
  const last = at === steps.length - 1;
  return {
    prompt: steps[at].prompt,
    last,
    action: last ? SYSTEM_BOTH_SIDES_COPY.done : SYSTEM_BOTH_SIDES_COPY.next,
  };
}
