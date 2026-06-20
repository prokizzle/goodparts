import { Colors, ROLES, roleCategoryToColor, StatusFilter, STATUS_FILTERS, RoleKey } from '../colors';

describe('Colors', () => {
  it('has all expected palette entries', () => {
    expect(Colors.primary).toBe('#3f5038');
    expect(Colors.accent).toBe('#c4956a');
    expect(Colors.background).toBe('#f4f1ec');
    expect(Colors.error).toBe('#c45b4a');
    expect(Colors.success).toBe('#5c8a54');
  });
});

describe('ROLES', () => {
  it('maps each role key to a label and color', () => {
    expect(ROLES.manager.label).toBe('Manager');
    expect(ROLES.manager.color).toBe(Colors.manager);
    expect(ROLES.protector.label).toBe('Protector');
    expect(ROLES.protector.color).toBe(Colors.protector);
  });

  it('has unknown as fallback role', () => {
    expect(ROLES.unknown.label).toBe('Unsettled');
    expect(ROLES.unknown.color).toBe(Colors.unknown);
  });
});

describe('roleCategoryToColor', () => {
  it('returns the color for known role categories (case-insensitive)', () => {
    expect(roleCategoryToColor('manager')).toBe(Colors.manager);
    expect(roleCategoryToColor('Manager')).toBe(Colors.manager);
    expect(roleCategoryToColor('MANAGER')).toBe(Colors.manager);
    expect(roleCategoryToColor('exile')).toBe(Colors.exile);
    expect(roleCategoryToColor('firefighter')).toBe(Colors.firefighter);
    expect(roleCategoryToColor('protector')).toBe(Colors.protector);
    expect(roleCategoryToColor('PROTECTOR')).toBe(Colors.protector);
  });

  it('returns unknown color for unrecognized categories', () => {
    expect(roleCategoryToColor('')).toBe(Colors.unknown);
    expect(roleCategoryToColor('goblin')).toBe(Colors.unknown);
    expect(roleCategoryToColor('self')).toBe(Colors.unknown);
  });
});

describe('STATUS_FILTERS', () => {
  it('has all, processing, complete, failed keys', () => {
    expect(Object.keys(STATUS_FILTERS)).toEqual(['all', 'processing', 'complete', 'failed']);
  });
});
