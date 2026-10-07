import type { useTheme } from '../../theme/ThemeContext';

type Colors = ReturnType<typeof useTheme>['colors'];

/** Speak freely's drawn height (GOO-977): taller than a prompt card's 36pt Record pill, since it
 *  is home's one primary control, and above both platforms' minimum hit target. */
export const SPEAK_FREELY_HEIGHT = 52;

/** The micFill glyph's size on the pill. */
export const SPEAK_FREELY_ICON_SIZE = 18;

/**
 * Speak freely's fill and ink. Enabled, it is the solid primary pill, deepened on press. Disabled
 * (no mic access yet, or a take in flight), it wears the prompt cards' disabled Record pair, so
 * every start control on home reads as off the same way.
 */
export function speakFreelyPillColors(
  colors: Pick<Colors, 'primary' | 'primaryDeep' | 'textOnPrimary' | 'hairline' | 'textMuted'>,
  state: { disabled: boolean; pressed: boolean },
): { fill: string; ink: string } {
  if (state.disabled) return { fill: colors.hairline, ink: colors.textMuted };
  return { fill: state.pressed ? colors.primaryDeep : colors.primary, ink: colors.textOnPrimary };
}
