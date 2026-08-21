/** Format a free-form descriptor for display: capitalize the first character, and
 *  additionally lowercase the tail only when the whole value is all-caps — so a shouted
 *  'PLACE' reads as 'Place' while an intentionally mixed-case 'Close Friend' is left
 *  untouched (lowercasing its tail would corrupt it to 'Close friend'). */
function formatLabelCase(value: string): string {
  const tail = value === value.toUpperCase() ? value.slice(1).toLowerCase() : value.slice(1);
  return value.charAt(0).toUpperCase() + tail;
}

/** The subtype descriptor for a mention (GOO-320): the detected relationship
 *  (capitalized, e.g. "Parent", "Coworker") when there is one, otherwise the mention
 *  type capitalized (e.g. "Pet", "Place" — GOO-328). The legacy Firestore 'scenario'
 *  value folds into "Situation" (GOO-461) — the chip rail and the kind glyph both
 *  read scenario as situation, and the caption must speak the same word. Falls back
 *  to "Person" so a card never shows an empty descriptor (title-cased to match the
 *  rest of the labels). */
export function mentionSubtypeLabel(mention: {
  type?: string | null;
  relationship?: string | null;
}): string {
  const relationship = mention.relationship?.trim();
  if (relationship) return formatLabelCase(relationship);
  const type = mention.type?.trim();
  if (!type) return 'Person';
  return type.toLowerCase() === 'scenario' ? 'Situation' : formatLabelCase(type);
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
