import { mentionTypeGlyph } from '../mentionTypeGlyph';

describe('mentionTypeGlyph', () => {
  it('maps the non-person kinds to their glyphs', () => {
    expect(mentionTypeGlyph('pet')).toBe('paw');
    expect(mentionTypeGlyph('place')).toBe('pin');
    expect(mentionTypeGlyph('situation')).toBe('calendar');
  });

  it('is case-insensitive and trims whitespace', () => {
    expect(mentionTypeGlyph('Pet')).toBe('paw');
    expect(mentionTypeGlyph('PLACE')).toBe('pin');
    expect(mentionTypeGlyph('  pet ')).toBe('paw');
  });

  it('folds the legacy scenario value into the situation glyph (Firestore-path parity with the filter rail)', () => {
    expect(mentionTypeGlyph('scenario')).toBe('calendar');
    expect(mentionTypeGlyph(' Scenario ')).toBe('calendar');
  });

  it('returns null for person / unknown / empty (caller shows the monogram)', () => {
    expect(mentionTypeGlyph('person')).toBeNull();
    expect(mentionTypeGlyph('organization')).toBeNull();
    expect(mentionTypeGlyph('')).toBeNull();
  });

  it('tolerates a null / undefined type', () => {
    expect(mentionTypeGlyph(null)).toBeNull();
    expect(mentionTypeGlyph(undefined)).toBeNull();
  });

  // Same regression suite as partRoleGlyph: a bare object-literal lookup returns
  // Object.prototype members for these keys — non-nullish, so `?? null` never
  // catches them and the caller would hand a function to <GoodPartsIcon>.
  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf'])(
    'returns null for the prototype key %s',
    (key) => {
      expect(mentionTypeGlyph(key)).toBeNull();
    },
  );
});
