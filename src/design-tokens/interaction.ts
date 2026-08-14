/** GOO-440: the single designed press-fade for opacity-feedback touchables.
 *  React Native's TouchableOpacity default is 0.2 — a harsh flash no one chose;
 *  48+ call sites were falling through to it. Fill-feedback surfaces (cards)
 *  use `colors.surfacePressed` instead — in dark mode an opacity nudge on a
 *  dark card over a dark canvas measures ~0.2 L*, an order of magnitude below
 *  the just-noticeable difference. */
export const ActiveOpacity = 0.7;
