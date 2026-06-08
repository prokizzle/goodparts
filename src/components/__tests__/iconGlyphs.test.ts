import { GLYPHS } from '../iconGlyphs';
import type { GoodPartsIconName } from '../iconGlyphs';

describe('GLYPHS', () => {
  it('has 30 entries', () => {
    expect(Object.keys(GLYPHS)).toHaveLength(30);
  });

  it('has entries for all common icons', () => {
    expect(GLYPHS.check).toBe('✓');
    expect(GLYPHS.mic).toBe('○');
    expect(GLYPHS.micFill).toBe('●');
    expect(GLYPHS.sparkles).toBe('✺');
    expect(GLYPHS.spinner).toBe('◌');
  });

  it('every value is a non-empty string', () => {
    for (const [name, glyph] of Object.entries(GLYPHS)) {
      expect(glyph).toBeTruthy();
    }
  });
});
