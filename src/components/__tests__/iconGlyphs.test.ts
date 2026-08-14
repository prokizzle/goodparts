import { Ionicons } from '@expo/vector-icons';

import { IONICON_NAMES, type GoodPartsIconName } from '../iconGlyphs';

// Public API surface, not the internal build path — glyphMap is the same
// table the component renders from.
const glyphmap = Ionicons.glyphMap;

// GOO-447 (AC 2): no glyph depends on platform font fallback. Every GoodParts
// icon name must resolve to a glyph that exists in the SHIPPED Ionicons font —
// a typo'd or vendor-removed name fails here instead of rendering a "?" box
// on someone's device.

const NAMES = Object.keys(IONICON_NAMES) as GoodPartsIconName[];

it.each(NAMES)('%s maps to a glyph in the bundled Ionicons font', (name) => {
  expect(glyphmap).toHaveProperty(IONICON_NAMES[name]);
});

it('the calm register holds: stateful forms are the only filled variants', () => {
  // Outline is the default language; a filled glyph must be a deliberate
  // state signal, not a style drift. This list is the complete set of them.
  const filled = NAMES.filter(
    (n) => !IONICON_NAMES[n].endsWith('-outline') && !['checkmark', 'chevron-back', 'chevron-forward', 'close', 'infinite', 'refresh', 'add', 'remove', 'pulse', 'ellipsis-horizontal'].includes(IONICON_NAMES[n]),
  );
  expect(filled.sort()).toEqual(['micFill', 'pause', 'stop']);
});
