import { partRoleGlyph } from '../partRoleGlyph';

describe('partRoleGlyph', () => {
  it('maps each known IFS role to its glyph', () => {
    expect(partRoleGlyph('manager')).toBe('gear');
    expect(partRoleGlyph('firefighter')).toBe('flame');
    expect(partRoleGlyph('exile')).toBe('moon');
    expect(partRoleGlyph('protector')).toBe('lock');
  });

  it('is case-insensitive', () => {
    expect(partRoleGlyph('Manager')).toBe('gear');
    expect(partRoleGlyph('FIREFIGHTER')).toBe('flame');
  });

  it('falls back to a neutral glyph for unknown / unrecognized roles', () => {
    expect(partRoleGlyph('unknown')).toBe('tag');
    expect(partRoleGlyph('self_energy')).toBe('tag');
    expect(partRoleGlyph('')).toBe('tag');
  });
});
