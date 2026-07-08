import type { GoodPartsIconName } from './iconGlyphs';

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

/** The list/avatar glyph for a part's role, with a neutral fallback. */
export function partRoleGlyph(roleCategory: string): GoodPartsIconName {
  return ROLE_GLYPHS[roleCategory.toLowerCase()] ?? 'tag';
}
