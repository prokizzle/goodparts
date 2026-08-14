import type { StyleProp, ViewStyle } from 'react-native';
import type { ThemeColors } from '../../design-tokens/colors';
import { Radius, Shadow } from '../../design-tokens/spacing';

/** The card chrome PressableSurface renders in every state. */
const base: ViewStyle = {
  borderRadius: Radius.lg,
  borderWidth: 0.5,
};

/** Resting style for the surface — also what the non-pressable View branch uses. */
export function restingSurfaceStyle(
  colors: ThemeColors,
  style: StyleProp<ViewStyle>,
  elevated: boolean,
): StyleProp<ViewStyle> {
  return [
    base,
    { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
    elevated && Shadow.cardWarm,
    style,
  ];
}

/** GOO-440: press feedback is a FILL change, not an opacity nudge — the old
 *  activeOpacity 0.74 measured dL* -0.22 in dark (card over canvas, both
 *  dark), an order of magnitude under the just-noticeable difference. The
 *  pressed fill comes last so it wins over any caller backgroundColor. Pure
 *  and exported so the guarantee is testable without a renderer (the repo's
 *  testing strategy keeps style introspection out of RTL render tests —
 *  context/decisions/011-testing-strategy.md). */
export function pressableSurfaceStyle(
  colors: ThemeColors,
  style: StyleProp<ViewStyle>,
  elevated: boolean,
): (state: { pressed: boolean }) => StyleProp<ViewStyle> {
  return ({ pressed }) => [
    restingSurfaceStyle(colors, style, elevated),
    pressed && { backgroundColor: colors.surfacePressed },
  ];
}
