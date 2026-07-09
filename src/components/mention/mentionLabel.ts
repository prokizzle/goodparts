/** The subtype descriptor for a mention (GOO-320): the detected relationship
 *  (capitalized, e.g. "Parent", "Coworker") when there is one, otherwise the plain
 *  mention type. Falls back to "person" so a card never shows an empty descriptor. */
export function mentionSubtypeLabel(mention: {
  type?: string | null;
  relationship?: string | null;
}): string {
  const relationship = mention.relationship?.trim();
  if (relationship) return relationship.charAt(0).toUpperCase() + relationship.slice(1);
  return mention.type?.trim() || 'person';
}
