/**
 * The "too blended" offer (GOO-979). Pure.
 *
 * Opened from a system edge, the protector-first Visit and the both-sides screen offer Self-Finding
 * for a user too blended to meet a part yet. It shows only before the user starts writing, and
 * only once its copy is reviewed (SYSTEM_BOTH_SIDES_COPY_REVIEWED).
 */

import { SYSTEM_BOTH_SIDES_COPY, SYSTEM_BOTH_SIDES_COPY_REVIEWED } from '../../data/systemBothSidesCopy';

export function tooBlendedOffer(
  fromEdge: boolean,
  writing: boolean,
  reviewed: boolean = SYSTEM_BOTH_SIDES_COPY_REVIEWED,
): { label: string; route: '/self-finding' } | null {
  if (!reviewed || !fromEdge || writing) return null;
  return { label: SYSTEM_BOTH_SIDES_COPY.tooBlended, route: '/self-finding' };
}
