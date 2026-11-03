import { Colors, ColorsDark, type ThemeColors } from '../colors';
import { CHIP_HOSTS, CHIP_TINT_ALPHA, chipLabelColor, composite, contrastRatio } from '../contrast';

// goodparts-0i1: every text/background pair the token layer offers, measured in both palettes.
// WCAG AA: 4.5:1 for text under 18.66px bold, which every pair here is (labels, chips, badges).
const AA = 4.5;

const PALETTES: [string, ThemeColors][] = [
  ['light', Colors],
  ['dark', ColorsDark],
];

/** The surfaces body text is set on. surfaceDeep is not one: see the pair list below. */
const TEXT_SURFACES = ['background', 'surface', 'surfaceCard', 'surfaceOverlay', 'surfaceFloating', 'surfacePressed'] as const;
const TEXT_ROLES = ['textPrimary', 'textSecondary', 'textMuted', 'accentText', 'errorText'] as const;

/** Ink on a filled control, and the fills each ink is allowed on. */
const ON_FILL: [keyof ThemeColors, (keyof ThemeColors)[]][] = [
  ['textOnPrimary', ['primary', 'primaryDeep']],
  ['textOnAccent', ['accent', 'accentDeep']],
];

/** Tones callers hand PartChip besides the role hues (EntryAnalysisSections, mention/[id]). */
const CHIP_TONES = ['manager', 'exile', 'firefighter', 'protector', 'unknown', 'accentText', 'textSecondary'] as const;

const chipFloor = (palette: ThemeColors, tone: string, ink: string) =>
  Math.min(...CHIP_HOSTS.map((host) => contrastRatio(ink, composite(tone, CHIP_TINT_ALPHA, palette[host]))));

describe('contrastRatio', () => {
  it('measures the WCAG ends of the scale', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#c4956a', '#c4956a')).toBe(1);
    // The audit's figure for white on light accent, the defect this ticket fixes.
    expect(contrastRatio('#ffffff', '#c4956a')).toBeCloseTo(2.67, 2);
  });

  it('is symmetric', () => {
    expect(contrastRatio('#2e3b2a', '#f4f1ec')).toBe(contrastRatio('#f4f1ec', '#2e3b2a'));
  });
});

describe('composite', () => {
  it('lays a tone over its host at the given alpha', () => {
    expect(composite('#000000', 0x80 / 255, '#ffffff')).toBe('#7f7f7f');
    expect(composite('#c4956a', 0, '#f4f1ec')).toBe('#f4f1ec');
    expect(composite('#c4956a', 1, '#f4f1ec')).toBe('#c4956a');
  });
});

describe.each(PALETTES)('%s palette: every token text/background pair clears AA', (_name, palette) => {
  it.each(TEXT_ROLES.flatMap((text) => TEXT_SURFACES.map((surface) => [text, surface] as const)))(
    '%s on %s',
    (text, surface) => {
      expect(contrastRatio(palette[text], palette[surface])).toBeGreaterThanOrEqual(AA);
    },
  );

  // surfaceDeep is the darkest light step; only primary ink is set on it (the offline banner).
  it('textPrimary on surfaceDeep', () => {
    expect(contrastRatio(palette.textPrimary, palette.surfaceDeep)).toBeGreaterThanOrEqual(AA);
  });

  it.each(ON_FILL.flatMap(([ink, fills]) => fills.map((fill) => [ink, fill] as const)))('%s on %s', (ink, fill) => {
    expect(contrastRatio(palette[ink], palette[fill])).toBeGreaterThanOrEqual(AA);
  });

  it.each(CHIP_TONES)('a %s chip label on its own tint, over every host', (tone) => {
    expect(chipFloor(palette, palette[tone], chipLabelColor(palette[tone], palette))).toBeGreaterThanOrEqual(AA);
  });
});

describe('the defects this guards (light palette)', () => {
  it('white on the accent fills fails, which is why textOnAccent exists', () => {
    expect(contrastRatio('#ffffff', Colors.accent)).toBeLessThan(AA);
    expect(contrastRatio('#ffffff', Colors.accentDeep)).toBeLessThan(AA);
  });

  it('textSecondary on surfaceDeep fails, which is why the offline banner sets textPrimary', () => {
    expect(contrastRatio(Colors.textSecondary, Colors.surfaceDeep)).toBeLessThan(AA);
  });

  it.each(['exile', 'firefighter', 'protector', 'unknown'] as const)('a raw %s label fails on its own tint', (role) => {
    expect(chipFloor(Colors, Colors[role], Colors[role])).toBeLessThan(AA);
  });
});

describe('chipLabelColor', () => {
  it('keeps a tone that already clears AA', () => {
    expect(chipLabelColor(Colors.manager, Colors)).toBe(Colors.manager);
    expect(chipLabelColor(ColorsDark.unknown, ColorsDark)).toBe(ColorsDark.unknown);
  });

  // The hue is what tells the roles apart; darkening scales every channel alike, so the channel
  // ratios, and with them the hue, survive.
  it('darkens a light-palette tone along its own hue', () => {
    const label = chipLabelColor(Colors.firefighter, Colors);
    expect(label).not.toBe(Colors.firefighter);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(label.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r / b).toBeCloseTo(0xc4 / 0x6a, 1);
  });

  it('lightens a dark-palette tone that falls short', () => {
    const tone = '#6a4a2a';
    const label = chipLabelColor(tone, ColorsDark);
    expect(contrastRatio(label, ColorsDark.background)).toBeGreaterThan(contrastRatio(tone, ColorsDark.background));
    expect(chipFloor(ColorsDark, tone, label)).toBeGreaterThanOrEqual(AA);
  });

  // part.color comes from the server and can be any hue.
  it.each(['#ffd400', '#00e5ff', '#ff3b30', '#9b59b6', '#cccccc', '#ffffff', '#000000', '#AABBCC'])(
    'reaches AA for an arbitrary server hue %s in both palettes',
    (tone) => {
      for (const [, palette] of PALETTES) {
        expect(chipFloor(palette, tone, chipLabelColor(tone, palette))).toBeGreaterThanOrEqual(AA);
      }
    },
  );

  // A host no ink can clear: the label goes as far as it can, to black.
  it('stops at black when nothing on the hue reaches AA', () => {
    const muddy = { ...Colors, surface: '#5a5a5a' };
    expect(chipLabelColor(Colors.firefighter, muddy)).toBe('#000000');
  });

  it('falls back to textPrimary for a tone that is not a six-digit hex', () => {
    for (const tone of ['', 'red', '#fff', 'rgb(1,2,3)', '#12345g']) {
      expect(chipLabelColor(tone, Colors)).toBe(Colors.textPrimary);
    }
  });
});
