import type { PartNameSuggestion } from '../../supabase/journal';

/** A part needs at least one entry before the backend has anything to ground a
 *  name suggestion in — the detail screen gates the "Suggest a name" affordance on
 *  this and otherwise shows a "journal more entries" hint (GOO-315). */
export function canSuggestNames(entryCount: number | null | undefined): boolean {
  return (entryCount ?? 0) >= 1;
}

/** Client-side clean-up of the suggestions before rendering: trim names, drop
 *  blanks, the part's current name, and case-insensitive duplicates. The edge
 *  function already does this, but a rename that lands between request and render
 *  (or a stale response) can reintroduce a clash, so guard here too. */
export function dedupeSuggestions(
  suggestions: readonly PartNameSuggestion[],
  currentName: string,
): PartNameSuggestion[] {
  const seen = new Set<string>([currentName.trim().toLowerCase()]);
  const out: PartNameSuggestion[] = [];
  for (const suggestion of suggestions) {
    const name = suggestion.name.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...suggestion, name });
  }
  return out;
}
