import type { RenamePersonResult } from '../../supabase/journal';

/**
 * Decision logic for renaming a mention, kept out of the screen.
 *
 * `app/mention/[id].tsx` is glue: it owns the Alert, the navigation and the setState. What
 * happens in response to `rename_person` is a decision with three outcomes and a couple of
 * fallbacks, and that belongs somewhere it can be tested without mounting a screen —
 * matching how the rest of this codebase splits `.tsx` from `.ts`.
 */

/** The subset of a mention this module needs. Structural so both the store's FSMention and a
 *  direct-fetch row satisfy it without adapting. */
export interface RenameableMention {
  id: string;
  name?: string | null;
  canonicalName?: string | null;
}

/**
 * What to show for a mention, preferring its display name.
 *
 * `||` rather than `??` on purpose: an empty-string name is as unusable as a missing one, and
 * `??` would happily render "". The rest of this screen already uses `name || canonicalName`
 * for exactly that reason.
 */
export function mentionDisplayName(mention: RenameableMention | undefined | null, fallback: string): string {
  if (!mention) return fallback;
  return mention.name || mention.canonicalName || fallback;
}

/** What the screen should do once `rename_person` has returned. */
export type RenamePlan =
  /** The rename applied; adopt the new canonical name. */
  | { action: 'applied'; canonicalName: string }
  /** A different mention already holds this name — offer to merge into it. */
  | { action: 'offer-merge'; collisionId: string; existingLabel: string }
  /** Collision with no target. Not expected, but must never be reported as success. */
  | { action: 'conflict' };

/**
 * Turn the RPC result into the screen's next move.
 *
 * The collision case carries a label rather than an id alone, because the prompt has to name
 * the mention being merged into and the id is meaningless to a user. `known` is the list the
 * screen already has; a collision against a mention outside it degrades to the typed name,
 * which is still truthful — that name is what collided.
 */
export function planRename(
  result: RenamePersonResult,
  attemptedName: string,
  known: readonly RenameableMention[],
): RenamePlan {
  if (!result.collision) {
    return { action: 'applied', canonicalName: result.canonicalName };
  }
  if (!result.collisionPersonId) {
    return { action: 'conflict' };
  }
  const other = known.find((m) => m.id === result.collisionPersonId);
  return {
    action: 'offer-merge',
    collisionId: result.collisionPersonId,
    existingLabel: mentionDisplayName(other, attemptedName),
  };
}

/**
 * Whether a rename is worth sending.
 *
 * Trims first, so trailing whitespace alone is not a change — the server trims too, and a
 * request that resolves to the current name would burn a round trip to do nothing.
 */
export function isRenameDirty(draft: string, current: RenameableMention): boolean {
  const trimmed = draft.trim();
  if (trimmed.length === 0) return false;
  return trimmed !== mentionDisplayName(current, '');
}
