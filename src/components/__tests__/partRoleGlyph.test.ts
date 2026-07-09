import { partRoleGlyph, partRoleLabel } from '../partRoleGlyph';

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

  it('tolerates a null / undefined role', () => {
    expect(partRoleGlyph(null)).toBe('tag');
    expect(partRoleGlyph(undefined)).toBe('tag');
  });
});

describe('partRoleLabel', () => {
  it('returns the friendly IFS label for known roles (case-insensitive)', () => {
    expect(partRoleLabel('manager')).toBe('Manager');
    expect(partRoleLabel('FIREFIGHTER')).toBe('Firefighter');
    expect(partRoleLabel('unknown')).toBe('Unsettled');
  });

  it('spaces separators for an unrecognized snake_case role', () => {
    expect(partRoleLabel('self_energy')).toBe('self energy');
  });

  it('returns "part" for a missing role', () => {
    expect(partRoleLabel(null)).toBe('part');
    expect(partRoleLabel(undefined)).toBe('part');
    expect(partRoleLabel('')).toBe('part');
  });
});
