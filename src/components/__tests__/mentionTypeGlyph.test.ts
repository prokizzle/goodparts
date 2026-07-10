import { mentionTypeGlyph } from '../mentionTypeGlyph';

describe('mentionTypeGlyph', () => {
  it('maps the non-person kinds to their glyphs', () => {
    expect(mentionTypeGlyph('pet')).toBe('paw');
    expect(mentionTypeGlyph('place')).toBe('pin');
  });

  it('is case-insensitive and trims whitespace', () => {
    expect(mentionTypeGlyph('Pet')).toBe('paw');
    expect(mentionTypeGlyph('PLACE')).toBe('pin');
    expect(mentionTypeGlyph('  pet ')).toBe('paw');
  });

  it('returns null for person / situation / scenario / unknown / empty (caller shows the monogram)', () => {
    expect(mentionTypeGlyph('person')).toBeNull();
    expect(mentionTypeGlyph('situation')).toBeNull();
    expect(mentionTypeGlyph('scenario')).toBeNull();
    expect(mentionTypeGlyph('')).toBeNull();
  });

  it('tolerates a null / undefined type', () => {
    expect(mentionTypeGlyph(null)).toBeNull();
    expect(mentionTypeGlyph(undefined)).toBeNull();
  });
});
