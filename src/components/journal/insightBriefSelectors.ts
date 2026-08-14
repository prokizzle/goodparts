import type { ThemeColors } from '../../design-tokens/colors';
import { Insight } from '../../data/model';

/** GOO-438: an insight's accent is spent on TWO duties with different WCAG
 *  floors — decorative fills (the glow strip, the 14% glyph tint) and
 *  informational ink (the eyebrow text, the glyph itself). One value cannot
 *  serve both in light mode (accent is 1.98:1 as text on the surface), so the
 *  selector returns the pair. A server-supplied accentColor overrides both —
 *  it always has, and the backend owns its contrast. Palette-parameterized so
 *  dark mode resolves dark inks (the old module-scope Colors froze light). */
export function insightAccentColor(
  colors: ThemeColors,
  insight: Pick<Insight, 'accentColor'>,
): { fill: string; ink: string } {
  if (insight.accentColor) return { fill: insight.accentColor, ink: insight.accentColor };
  return { fill: colors.accent, ink: colors.accentText };
}

/** GOO-451: opacity for the decorative glow circle, per resolved scheme.
 *  The light canvas (#f4f1ec) is "warm wash over white" by design, and the glow
 *  is "warm accent at low alpha over the white card" — the same operation. At
 *  the original 12% they converged: the composited glow sat 0.58 L* from the
 *  canvas (below the ~1.0 JND), so the circle read as a disc of exactly the
 *  canvas colour — a hole punched in the card, not a glow (device report,
 *  2026-08-12). 26% lands the composite at #f0e3d8: 4.3 L* from the canvas and
 *  9.0 L* from the card, a deliberate wash. Dark never converged (7.6 L* from
 *  its card at 12%), so it keeps the subtler value. The composite distances are
 *  pinned by the guard test in __tests__/insightBriefSelectors.test.ts. */
export function insightGlowAlpha(resolved: 'light' | 'dark'): number {
  return resolved === 'light' ? 0.26 : 0.12;
}

export function insightEyebrowLabel(type: string): string {
  return type.toUpperCase();
}
