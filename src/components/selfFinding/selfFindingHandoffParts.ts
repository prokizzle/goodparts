/**
 * Which parts a saved practice offers a Visit with (GOO-707). The offer is optional and never
 * chosen for the user: it lists parts, and "Back home" stays the way out.
 *
 * Only a part whose Visit has a prompt WITHOUT go-deeper consent is listed. That leaves out an
 * exile, whose one prompt turns toward the hurt: the practice has not read its consent, and the
 * part detail stays the only door to it (GOO-609). No automatic exile push, as the issue asks.
 * The Visit still reads the part's own consent when it opens, as it does from part detail.
 *
 * A note that reads as crisis offers no Visit. The saved panel shows the crisis resources for it
 * (GOO-760), and a practice that ends there is not the moment to suggest more inner work.
 *
 * Pure: the component passes the store's parts in.
 */

import type { FSPart } from '../../store/journalStoreTypes';
import { detectCrisisSignal } from '../../services/crisisSignal';
import { visitPromptChoice, type ConsentRead } from '../visit/visitPrompt';

/** A short list: the parts seen most recently. The part list in Settings has the rest. */
export const HANDOFF_PART_LIMIT = 5;

/** The practice reads no consent, so it offers only what a Visit may ask without one. */
const NO_GRANT: ConsentRead = { kind: 'settled', status: null };

/** Undated parts sort last. Zero, not a subtraction, for two of them: -Infinity minus itself is NaN. */
const seenAt = (part: FSPart): number => part.lastSeen?.getTime() ?? Number.NEGATIVE_INFINITY;
const newestFirst = (a: FSPart, b: FSPart): number => (seenAt(a) === seenAt(b) ? 0 : seenAt(b) > seenAt(a) ? 1 : -1);

export function handoffParts(parts: readonly FSPart[], limit: number = HANDOFF_PART_LIMIT): FSPart[] {
  // filter returns a new array, so the sort never reorders the store's.
  return parts
    .filter((part) => visitPromptChoice(part.roleCategory, NO_GRANT).kind === 'ready')
    .sort(newestFirst)
    .slice(0, limit);
}

export function mayOfferHandoff(note: string | null): boolean {
  return !detectCrisisSignal([note]).detected;
}
