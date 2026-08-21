import type { GoodPartsIconName } from './iconGlyphs';

// Non-person kinds get a distinct glyph so they read differently from people in the
// Mentions list + detail (GOO-328; situation since GOO-461). People keep their letter
// monogram (a name is meaningful) — anything without a distinct kind glyph returns
// null, and the caller falls back to the monogram. Mirrors partRoleGlyph. The
// calendar glyph reads "recurring" — a situation is a repeated context ("the
// standup", "Sunday dinner"), and the legacy Firestore 'scenario' value folds into
// it here just as it folds into the situation chip in mentionKindFilter.
const KIND_GLYPHS: Partial<Record<string, GoodPartsIconName>> = {
  pet: 'paw',
  place: 'pin',
  situation: 'calendar',
  scenario: 'calendar',
};

/** The distinct avatar glyph for a mention kind, or null when the kind has none
 *  (person, or a missing/unknown type) — the caller renders the name monogram
 *  instead. Tolerates a null/undefined type (the Supabase path doesn't guarantee
 *  it) and trims/lowercases before lookup so '  Pet ' still resolves. Object.hasOwn
 *  for the same reason as partRoleGlyph: a bare lookup on an object literal returns
 *  Object.prototype members for keys like 'constructor' — non-nullish, so `?? null`
 *  never catches them and the caller would hand a function to <GoodPartsIcon>. */
export function mentionTypeGlyph(type: string | null | undefined): GoodPartsIconName | null {
  const key = type?.trim().toLowerCase();
  return key !== undefined && Object.hasOwn(KIND_GLYPHS, key) ? (KIND_GLYPHS[key] as GoodPartsIconName) : null;
}
