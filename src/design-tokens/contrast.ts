import type { ThemeColors } from './colors';

/** The alpha of the tone PartChip lays behind its label (`${tone}24`). */
export const CHIP_TINT_ALPHA = 0x24 / 255;

/** WCAG AA for text below the large-text size, which chip labels are. */
const AA_TEXT = 4.5;
/** The surfaces a chip sits on; the label has to clear AA over the worst of them. */
export const CHIP_HOSTS = ['background', 'surface', 'surfaceCard'] as const;
/** Steps from the tone to black or white. 100 (1% each) keeps the label as near the tone as AA allows. */
const STEPS = 100;

const HEX6 = /^#[0-9a-f]{6}$/i;

function toRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two six-digit hex colors. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * `tone` laid over `host` at `alpha`, as the screen shows it. Both colors are six-digit hex and
 * `alpha` is in [0, 1]; callers pass token values and CHIP_TINT_ALPHA, so neither is checked here.
 */
export function composite(tone: string, alpha: number, host: string): string {
  const top = toRgb(tone);
  const under = toRgb(host);
  return toHex(top.map((v, i) => v * alpha + under[i] * (1 - alpha)));
}

/**
 * The label color for a chip tinted with `tone` (goodparts-0i1). The tone keeps the dot and the
 * tint; the label is the tone itself when that already reads at AA over every chip host, or else
 * the nearest color on the same hue that does: darkened toward black on a light palette, lifted
 * toward white on a dark one. Scaling every channel alike keeps the hue, which is what tells the
 * roles apart. A tone that is not a six-digit hex (part.color comes from the server) gets
 * textPrimary.
 */
export function chipLabelColor(tone: string, palette: ThemeColors): string {
  if (!HEX6.test(tone)) return palette.textPrimary;
  const tints = CHIP_HOSTS.map((host) => composite(tone, CHIP_TINT_ALPHA, palette[host]));
  const reads = (ink: string) => tints.every((tint) => contrastRatio(ink, tint) >= AA_TEXT);
  const darken = relativeLuminance(palette.background) > 0.5;
  const rgb = toRgb(tone);
  for (let i = 0; ; i += 1) {
    const t = i / STEPS;
    const ink = toHex(rgb.map((v) => (darken ? v * (1 - t) : v + (255 - v) * t)));
    // At the last step the ink is black or white, the most any label can do.
    if (i === STEPS || reads(ink)) return ink;
  }
}
