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

export interface ValenceTone {
  label: string;
  tone: 'warm' | 'neutral' | 'tense';
}

/** The warm/neutral/tense reading of a person's emotional valence (GOO-331), or null
 *  when there's no (finite) valence to show. Valence runs -1 (tense) .. 1 (warm). */
export function valenceLabel(valence: number | null | undefined): ValenceTone | null {
  if (typeof valence !== 'number' || !Number.isFinite(valence)) return null;
  if (valence > 0.33) return { label: 'Warm', tone: 'warm' };
  if (valence < -0.33) return { label: 'Tense', tone: 'tense' };
  return { label: 'Neutral', tone: 'neutral' };
}
