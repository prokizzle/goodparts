import { GLYPHS } from '../iconGlyphs';
import type { GoodPartsIconName } from '../iconGlyphs';

describe('GLYPHS', () => {
  it('has 37 entries', () => {
    expect(Object.keys(GLYPHS)).toHaveLength(37);
  });

  it('has entries for all common icons', () => {
    expect(GLYPHS.check).toBe('✓');
    expect(GLYPHS.mic).toBe('○');
    expect(GLYPHS.micFill).toBe('●');
    expect(GLYPHS.sparkles).toBe('✺');
    expect(GLYPHS.spinner).toBe('◌');
    expect(GLYPHS.close).toBe('✕');
    expect(GLYPHS.chevronLeft).toBe('‹');
    expect(GLYPHS.lock).toBe('⚿');
    expect(GLYPHS.sun).toBe('☀');
    expect(GLYPHS.moon).toBe('☾');
    expect(GLYPHS.paw).toBe('❈');
    expect(GLYPHS.pin).toBe('⌖');
  });

  it('every value is a non-empty string', () => {
    for (const [name, glyph] of Object.entries(GLYPHS)) {
      expect(glyph).toBeTruthy();
    }
  });
});
