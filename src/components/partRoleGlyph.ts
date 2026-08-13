import type { GoodPartsIconName } from './iconGlyphs';
import { ROLES } from '../design-tokens/colors';

// Part names all start with "The", so a letter monogram is useless in list rows
// and detail avatars. Show a glyph for the part's IFS role instead. The taxonomy
// (manager / firefighter / exile / protector) matches the detection pipeline;
// unknown / unsettled and any unrecognized role fall back to a neutral tag.
const ROLE_GLYPHS: Record<string, GoodPartsIconName> = {
  manager: 'gear',
  firefighter: 'flame',
  exile: 'moon',
  protector: 'lock',
};

/** The list/avatar glyph for a part's role, with a neutral fallback. Tolerates a
 *  null/undefined role (the Supabase path doesn't guarantee it). */
export function partRoleGlyph(roleCategory: string | null | undefined): GoodPartsIconName {
  // Own-property guarded: ROLE_GLYPHS is an object literal, so a bare lookup returns a
  // FUNCTION for keys that collide with Object.prototype — `partRoleGlyph('constructor')`
  // returned the Object constructor rather than falling back to 'tag', because `?? 'tag'`
  // only catches null/undefined. Latent rather than live (role_category is a Postgres enum,
  // so it cannot hold 'constructor'), but the fallback is the whole point of this function.
  if (!roleCategory) return 'tag';
  const key = roleCategory.toLowerCase();
  return Object.hasOwn(ROLE_GLYPHS, key) ? ROLE_GLYPHS[key] : 'tag';
}

/** A human-readable role label (Manager / Firefighter / …) for display and a11y,
 *  so a raw snake_case taxonomy value isn't read literally. Falls back to the raw
 *  role with separators spaced, or "part" when the role is missing. */
export function partRoleLabel(roleCategory: string | null | undefined): string {
  if (!roleCategory) return 'part';
  const role = roleCategory.toLowerCase();
  return ROLES[role as keyof typeof ROLES]?.label ?? roleCategory.replace(/[_-]+/g, ' ');
}
