import type { GoodPartsIconName } from './iconGlyphs';

// Pets and places get a distinct glyph so they read differently from people in the
// Mentions list + detail (GOO-328). People keep their letter monogram (a name is
// meaningful), and so do situations/scenarios — anything without a distinct kind
// glyph returns null, and the caller falls back to the monogram. Mirrors partRoleGlyph.
const KIND_GLYPHS: Partial<Record<string, GoodPartsIconName>> = {
  pet: 'paw',
  place: 'pin',
};

/** The distinct avatar glyph for a mention kind, or null when the kind has none
 *  (person, situation, scenario, or a missing/unknown type) — the caller renders the
 *  name monogram instead. Tolerates a null/undefined type (the Supabase path doesn't
 *  guarantee it) and trims/lowercases before lookup so '  Pet ' still resolves. */
export function mentionTypeGlyph(type: string | null | undefined): GoodPartsIconName | null {
  const key = type?.trim().toLowerCase();
  return (key ? KIND_GLYPHS[key] : undefined) ?? null;
}
