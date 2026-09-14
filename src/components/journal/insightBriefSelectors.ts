import type { ThemeColors } from '../../design-tokens/colors';
import { Insight } from '../../data/model';

/** GOO-438: an insight's accent is spent on TWO duties with different WCAG
 *  floors — decorative fills (the 14% glyph tint) and informational ink (the
 *  eyebrow text, the glyph itself). One value cannot serve both in light mode
 *  (accent is 1.98:1 as text on the surface), so the selector returns the pair.
 *  A server-supplied accentColor overrides both — it always has, and the
 *  backend owns its contrast. Palette-parameterized so dark mode resolves dark
 *  inks (the old module-scope Colors froze light).
 *
 *  The GOO-451 glow circle (and its per-scheme insightGlowAlpha) is gone: the
 *  baseline-ui pass removed decorative glows from the card entirely. */
export function insightAccentColor(
  colors: ThemeColors,
  insight: Pick<Insight, 'accentColor'>,
): { fill: string; ink: string } {
  if (insight.accentColor) return { fill: insight.accentColor, ink: insight.accentColor };
  return { fill: colors.accent, ink: colors.accentText };
}

export function insightEyebrowLabel(type: string): string {
  return type.toUpperCase();
}
