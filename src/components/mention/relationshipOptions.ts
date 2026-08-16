/** GOO-457: the picker's quick choices. The DB column stays free text — this
 *  list is client sugar over common cases; "something else" writes whatever
 *  the user types. Lowercase to match what detection writes ("coworker"), so
 *  a corrected value and a detected value compare cleanly. */
export const RELATIONSHIP_OPTIONS = [
  'partner',
  'friend',
  'family',
  'parent',
  'sibling',
  'child',
  'coworker',
  'boss',
  'therapist',
  'acquaintance',
] as const;

/** Sentence-case for display; values stay lowercase in storage. */
export function relationshipLabel(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}
