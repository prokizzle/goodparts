/**
 * Which Visit handoff a system edge offers (GOO-955). Pure.
 *
 * - Protector-first: a supportive edge whose source is a known protector role opens that
 *   protector's Visit first. The protected part is offered afterwards, never started for the user,
 *   and only once its go-deeper consent is a settled 'granted': 'not_yet', 'revoked', a failed
 *   read and no read all suppress the offer.
 * - Both sides: a polarized pair hears each side in turn through static prompts, then a closing
 *   reflection prompt. All are read-only in GOO-979. No generated dialogue (that stays GOO-604).
 *
 * Everything returns null when SYSTEM_HANDOFF_COPY_REVIEWED is false (reviewed 2026-10-07).
 */

import { SYSTEM_HANDOFF_COPY, SYSTEM_HANDOFF_COPY_REVIEWED } from '../../data/systemHandoffCopy';
import type { SystemEdge } from '../../supabase/systemEdgesMapper';
import { mayOfferExileForward, visitRoleKey, type ConsentRead } from '../visit/visitPrompt';

export interface HandoffPart { id: string; name: string }

/**
 * Ids only: part names are journal content, and a route lands in navigation state, Sentry
 * breadcrumbs and logs. The Visit re-resolves the edge from `edgeId` (GOO-979).
 */
export interface VisitRoute { pathname: '/visit/[partId]'; params: { partId: string; edgeId?: string } }

export type SystemHandoff =
  | {
    kind: 'protector_first';
    edgeId: string;
    protector: HandoffPart;
    guarded: HandoffPart;
    action: string;
    opener: string;
    route: VisitRoute;
  }
  | { kind: 'both_sides'; edgeId: string; sides: readonly [HandoffPart, HandoffPart]; action: string };

export interface BothSidesStep { side: HandoffPart | null; prompt: string; optional: boolean }

const KNOWN_PROTECTOR_ROLES = ['MANAGER', 'FIREFIGHTER', 'PROTECTOR'];

const part = (endpoint: SystemEdge['source']): HandoffPart => ({ id: endpoint.id, name: endpoint.name });
const visitRoute = (partId: string, edgeId?: string): VisitRoute =>
  ({ pathname: '/visit/[partId]', params: edgeId ? { partId, edgeId } : { partId } });

export function systemHandoff(edge: SystemEdge, reviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED): SystemHandoff | null {
  if (!reviewed) return null;
  if (edge.type === 'polarized') {
    return {
      kind: 'both_sides', edgeId: edge.id, sides: [part(edge.source), part(edge.target)],
      action: SYSTEM_HANDOFF_COPY.bothSidesAction,
    };
  }
  if (!KNOWN_PROTECTOR_ROLES.includes(visitRoleKey(edge.source.role))) return null;
  const protector = part(edge.source);
  const guarded = part(edge.target);
  return {
    kind: 'protector_first', edgeId: edge.id, protector, guarded,
    action: SYSTEM_HANDOFF_COPY.protectorFirstAction(protector.name),
    opener: SYSTEM_HANDOFF_COPY.protectorFirstOpener(protector.name, guarded.name),
    route: visitRoute(protector.id, edge.id),
  };
}

/** The offer shown after the protector's Visit, or null. The user starts it; nothing auto-starts. */
export function protectedPartOffer(
  handoff: SystemHandoff | null,
  guardedConsent: ConsentRead,
  reviewed: boolean = SYSTEM_HANDOFF_COPY_REVIEWED,
): { label: string; route: VisitRoute } | null {
  if (!reviewed || handoff?.kind !== 'protector_first') return null;
  if (!mayOfferExileForward(guardedConsent)) return null;
  return { label: SYSTEM_HANDOFF_COPY.protectedOffer(handoff.guarded.name), route: visitRoute(handoff.guarded.id) };
}

/** Each side in turn (wants, then fears of the other), then the closing reflection prompt. */
export function bothSidesSteps(a: HandoffPart, b: HandoffPart): BothSidesStep[] {
  const hear = (side: HandoffPart, other: HandoffPart): BothSidesStep[] => [
    { side, prompt: SYSTEM_HANDOFF_COPY.sideWants(side.name), optional: false },
    { side, prompt: SYSTEM_HANDOFF_COPY.sideFears(side.name, other.name), optional: false },
  ];
  return [...hear(a, b), ...hear(b, a), { side: null, prompt: SYSTEM_HANDOFF_COPY.bothSidesNote, optional: true }];
}
