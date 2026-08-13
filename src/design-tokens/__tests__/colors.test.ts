import { Colors, ColorsDark, ROLES, roleCategoryToColor, StatusFilter, STATUS_FILTERS, RoleKey } from '../colors';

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

/**
 * Contrast is a property of the token PAIR, not of either colour alone, so it is
 * checked here rather than at each call site.
 *
 * The pair that matters most is textOnPrimary against primary: ColorsDark.primary
 * is a light sage (#a8b5a0), so a filled button that paints raw white on it lands
 * at 2.15:1 — below even the 3:1 large-text floor. textOnPrimary exists precisely
 * to flip for that case, and this pins it so a future palette change cannot
 * quietly undo it.
 */
function relativeLuminance(hex: string): number {
  const channels = (hex.replace('#', '').match(/../g) ?? []).map((pair) => {
    const v = parseInt(pair, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('token contrast', () => {
  // WCAG AA for normal-size text. Button labels here are 14px, below the 18.66px
  // bold threshold that would allow the looser 3:1.
  const AA_NORMAL = 4.5;

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ])('textOnPrimary is readable on primary in the %s palette', (_name, palette) => {
    expect(contrastRatio(palette.textOnPrimary, palette.primary)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('is the reason filled buttons must not use raw white in dark mode', () => {
    // Documents the defect this guards against rather than asserting a bug is present.
    expect(contrastRatio(ColorsDark.white, ColorsDark.primary)).toBeLessThan(AA_NORMAL);
    expect(contrastRatio(ColorsDark.textOnPrimary, ColorsDark.primary)).toBeGreaterThanOrEqual(AA_NORMAL);
  });
});

describe('roleCategoryToColor prototype-collision inputs (regression)', () => {
  // Same latent bug as partRoleGlyph: a bare lookup on an object literal returns a
  // function for a prototype-member key, which `?? Colors.unknown` cannot catch.
  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf'])(
    'falls back to the unknown colour for %s',
    (key) => {
      expect(roleCategoryToColor(key)).toBe(Colors.unknown);
    },
  );
});

