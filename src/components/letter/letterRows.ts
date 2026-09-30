/**
 * Which Letters rows can open (GOO-787 review). Pure.
 *
 * A row opens entry detail, which finds its entry among the journal's loaded pages and has no
 * single-entry read of its own. A letter older than those pages would open to "Entry not found", so
 * it is left out; scrolling the journal further back loads it, and its row then shows.
 */

import type { LetterRow } from '../../supabase/journal';

export function openableLetterRows(
  rows: readonly LetterRow[],
  entries: readonly { readonly id: string }[],
): LetterRow[] {
  const loaded = new Set(entries.map((e) => e.id));
  return rows.filter((r) => loaded.has(r.entryId));
}
