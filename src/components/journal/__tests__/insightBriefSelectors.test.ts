import {
  insightAccentColor,
  insightEyebrowLabel,
  insightGlowAlpha,
} from '../insightBriefSelectors';
import { Colors, ColorsDark } from '../../../design-tokens/colors';

// -- CIE L* helpers for the GOO-451 composite guard ---------------------------

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function cieLightness(rgb: [number, number, number]): number {
  const lin = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return y <= 216 / 24389 ? (y * 24389) / 27 : Math.cbrt(y) * 116 - 16;
}

function composite(fg: string, bg: string, alpha: number): [number, number, number] {
  const f = channels(fg);
  const b = channels(bg);
  return f.map((c, i) => alpha * c + (1 - alpha) * b[i]) as [number, number, number];
}

describe('insightAccentColor (GOO-438: fill/ink duty split)', () => {
  it('a server-supplied accentColor overrides BOTH duties', () => {
    expect(insightAccentColor(Colors, { accentColor: '#ff0000' })).toEqual({
      fill: '#ff0000',
      ink: '#ff0000',
    });
  });

  it('falls back to accent for fills and accentText for ink when accentColor is undefined', () => {
    expect(insightAccentColor(Colors, { accentColor: undefined })).toEqual({
      fill: Colors.accent,
      ink: Colors.accentText,
    });
  });

  it('treats empty string as absent (the pre-split behaviour, kept)', () => {
    expect(insightAccentColor(Colors, { accentColor: '' })).toEqual({
      fill: Colors.accent,
      ink: Colors.accentText,
    });
  });

  it('resolves through the palette it is handed — dark mode gets dark tokens', () => {
    expect(insightAccentColor(ColorsDark, { accentColor: undefined })).toEqual({
      fill: ColorsDark.accent,
      ink: ColorsDark.accentText,
    });
  });
});

describe('insightGlowAlpha (GOO-451: glow must not composite to the canvas colour)', () => {
  it('light mode needs the stronger wash', () => {
    expect(insightGlowAlpha('light')).toBe(0.26);
  });

  it('dark mode keeps the original subtle wash', () => {
    expect(insightGlowAlpha('dark')).toBe(0.12);
  });

  // The bug this pins: light canvas is "warm wash over white" BY DESIGN, and the
  // glow is "warm accent at low alpha over the white card" — the same operation.
  // At 12% they converged (dL* 0.58 from the canvas), so the glow circle read as
  // a disc of exactly the canvas colour: a hole punched in the card. Device
  // report, 2026-08-12. The guard demands the composited glow sit a visible
  // distance (>= 2 L*, twice the ~1.0 JND for large areas) from BOTH the canvas
  // and the card, in BOTH palettes — so the convergence cannot silently return
  // if any of accent / surfaceCard / background / the alphas moves.
  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('%s: composited glow is visibly distinct from canvas AND card', (scheme, palette) => {
    const glow = cieLightness(
      composite(palette.accent, palette.surfaceCard, insightGlowAlpha(scheme)),
    );
    expect(Math.abs(glow - cieLightness(channels(palette.background)))).toBeGreaterThanOrEqual(2);
    expect(Math.abs(glow - cieLightness(channels(palette.surfaceCard)))).toBeGreaterThanOrEqual(2);
  });
});

describe('insightEyebrowLabel', () => {
  it('uppercases a lowercase type', () => {
    expect(insightEyebrowLabel('reflection')).toBe('REFLECTION');
  });

  it('uppercases a mixed-case type', () => {
    expect(insightEyebrowLabel('weeklyBrief')).toBe('WEEKLYBRIEF');
  });

  it('returns empty string unchanged', () => {
    expect(insightEyebrowLabel('')).toBe('');
  });

  it('leaves already-uppercase type unchanged', () => {
    expect(insightEyebrowLabel('INSIGHT')).toBe('INSIGHT');
  });
});
