import type { TextStyle } from 'react-native';
import { Typography, makeTypography, type TypographyVariant, FontFamilies, Tracking } from '../typography';
import { Colors, ColorsDark, type ThemeColors } from '../colors';

describe('Typography', () => {
  it('defines display as DM Serif Display at 34pt', () => {
    expect(Typography.display.fontFamily).toBe('DMSerifDisplay-Regular');
    expect(Typography.display.fontSize).toBe(34);
  });

  it('defines body as DM Sans at 17pt', () => {
    expect(Typography.body.fontFamily).toBe('DMSans-Regular');
    expect(Typography.body.fontSize).toBe(17);
  });

  it('has all expected style keys', () => {
    const keys = Object.keys(Typography);
    expect(keys).toContain('display');
    expect(keys).toContain('title');
    expect(keys).toContain('headline');
    expect(keys).toContain('body');
    expect(keys).toContain('footnote');
    expect(keys).toContain('caption');
    expect(keys).toContain('sectionEyebrow');
    expect(keys).toContain('tabLabel');
    expect(keys).toContain('journalBody');
    expect(keys).toContain('journalTime');
  });

  // GOO-435: a color baked into a static token IS the rendered color wherever a
  // call site forgets to override it — RN Text inherits nothing — so the light
  // palette's ink shipped onto the dark canvas at 1.406:1. Color must only ever
  // arrive via makeTypography.
  it.each(Object.keys(Typography) as TypographyVariant[])(
    '%s carries no color of its own',
    (variant) => {
      expect(Object.hasOwn(Typography[variant], 'color')).toBe(false);
    },
  );

  it.each([
    ['captionLabel', 12, 'DMSans-Regular', Tracking.label],
    ['captionBoldTracked', 12, 'DMSans-Bold', Tracking.subtle],
    ['captionBoldLabel', 12, 'DMSans-Bold', Tracking.label],
    ['chipLabel', 11.5, 'DMSans-Bold', Tracking.subtle],
    ['microLabel', 11, 'DMSans-Bold', Tracking.label],
    ['microWide', 11, 'DMSans-Bold', Tracking.wide],
    ['microEyebrow', 11, 'DMSans-Bold', Tracking.eyebrow],
    ['badgeLabel', 10, 'DMSans-Bold', Tracking.wide],
  ] as const)('tracked variant %s is %spt %s on its Tracking token', (variant, size, family, track) => {
    expect(Typography[variant].fontSize).toBe(size);
    expect(Typography[variant].fontFamily).toBe(family);
    expect(Typography[variant].letterSpacing).toBe(track);
  });

  it('captionLabel uppercases, so stat labels and eyebrows need no transform of their own', () => {
    expect(Typography.captionLabel.textTransform).toBe('uppercase');
  });

  it('keeps non-color styling intact', () => {
    expect(Typography.journalTime.fontVariant).toEqual(['tabular-nums']);
    expect(Typography.sectionEyebrow.textTransform).toBe('uppercase');
    expect(Typography.sectionEyebrow.letterSpacing).toBe(1.5);
  });
});

describe('makeTypography', () => {
  const VARIANT_ROLE: Record<Exclude<TypographyVariant, 'tabLabel'>, keyof ThemeColors> = {
    display: 'textPrimary',
    title: 'textPrimary',
    title2: 'textPrimary',
    title3: 'textPrimary',
    headline: 'textPrimary',
    body: 'textPrimary',
    callout: 'textPrimary',
    journalBody: 'textPrimary',
    subheadline: 'textSecondary',
    sectionEyebrow: 'textSecondary',
    footnote: 'textMuted',
    caption: 'textMuted',
    captionBold: 'textMuted',
    journalTime: 'textMuted',
    captionLabel: 'textMuted',
    captionBoldTracked: 'textMuted',
    captionBoldLabel: 'textMuted',
    chipLabel: 'textMuted',
    microLabel: 'textMuted',
    microWide: 'textMuted',
    microEyebrow: 'textSecondary',
    badgeLabel: 'textMuted',
  };

  it.each(Object.entries(VARIANT_ROLE))(
    '%s takes the palette %s in both themes',
    (variant, role) => {
      const light = makeTypography(Colors);
      const dark = makeTypography(ColorsDark);
      expect(light[variant as TypographyVariant].color).toBe(Colors[role]);
      expect(dark[variant as TypographyVariant].color).toBe(ColorsDark[role]);
    },
  );

  it('leaves tabLabel colorless for NativeTabBar to tint per-state', () => {
    expect(Object.hasOwn(makeTypography(Colors).tabLabel, 'color')).toBe(false);
  });

  it('scales fontSize and lineHeight of a serif variant, not letterSpacing', () => {
    const type = makeTypography(Colors, 1.3);
    expect(type.display.fontSize).toBeCloseTo(34 * 1.3);
    expect(type.display.lineHeight).toBeCloseTo(38 * 1.3);
    expect(type.display.letterSpacing).toBe(-0.3);
  });

  it('scales fontSize and lineHeight of a sans variant', () => {
    const type = makeTypography(Colors, 1.3);
    expect(type.body.fontSize).toBeCloseTo(17 * 1.3);
    expect(type.body.lineHeight).toBeCloseTo(24 * 1.3);
  });

  it('defaults to scale 1, leaving metrics untouched', () => {
    const type = makeTypography(Colors);
    expect(type.body.fontSize).toBe(17);
    expect(type.body.lineHeight).toBe(24);
    expect(type.journalTime.lineHeight).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// THE CONTRAST MATRIX (GOO-435 / GOO-436 / GOO-438)
//
// Every colored variant, on every surface a card or screen can paint, in both
// palettes. This is the test that was missing when GOO-435 shipped light ink
// onto the dark canvas (1.406:1), when GOO-436 found the same on cards, and
// when GOO-438 measured light textMuted at 3.185:1 on white.
// ---------------------------------------------------------------------------

// WCAG 2.x relative luminance + contrast ratio, implemented here on purpose so
// the gate cannot drift with a helper-library change.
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

describe('contrast matrix: every variant x every surface x both palettes', () => {
  const SURFACES = ['background', 'surface', 'surfaceCard'] as const;
  const PALETTES: ReadonlyArray<readonly [string, ThemeColors]> = [
    ['light', Colors],
    ['dark', ColorsDark],
  ];

  const cases = PALETTES.flatMap(([paletteName, palette]) => {
    const type = makeTypography(palette);
    return (Object.keys(type) as TypographyVariant[])
      .filter((variant) => variant !== 'tabLabel') // tinted per-state by NativeTabBar
      .flatMap((variant) =>
        SURFACES.map((surfaceKey) => {
          const style: TextStyle = type[variant];
          // 18px+ text gets WCAG AA's large-text floor; everything else 4.5:1.
          const minimum = (style.fontSize as number) >= 18 ? 3 : 4.5;
          return [paletteName, variant, surfaceKey, style.color as string, palette[surfaceKey], minimum] as const;
        }),
      );
  });

  it.each(cases)(
    '%s %s on %s meets WCAG AA',
    (_paletteName, _variant, _surfaceKey, textColor, surfaceColor, minimum) => {
      expect(contrastRatio(textColor, surfaceColor)).toBeGreaterThanOrEqual(minimum);
    },
  );
});

// GOO-502: without includeFontPadding:false Android reserves extra vertical
// space above/below DM Serif/DM Sans and baselines sit visibly lower than iOS
// in fixed-height rows. iOS ignores the flag, so it lives on every variant.
describe('includeFontPadding (GOO-502)', () => {
  it('is disabled on every typography variant', () => {
    for (const [name, style] of Object.entries(Typography)) {
      expect({ name, includeFontPadding: (style as { includeFontPadding?: boolean }).includeFontPadding }).toEqual({
        name,
        includeFontPadding: false,
      });
    }
  });
});

describe('FontFamilies (GOO-502)', () => {
  it('exports the three loaded faces for call sites that set weight', () => {
    // A bare fontWeight without a family falls back to the system font on both
    // platforms; sweep sites use these names instead of retyping strings.
    expect(FontFamilies).toEqual({
      serif: 'DMSerifDisplay-Regular',
      sans: 'DMSans-Regular',
      sansBold: 'DMSans-Bold',
    });
  });
});
