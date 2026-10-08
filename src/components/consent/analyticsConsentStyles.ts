import { StyleSheet } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import type { ThemeColors } from '../../design-tokens/colors';

/** The choice buttons' height floor: the onboarding CTA's, and never under the platform target. */
export const ANALYTICS_CHOICE_MIN_HEIGHT = Math.max(54, HitTarget);

/**
 * The analytics consent's styles (GOO-969). Allow and Not now are equally prominent by
 * construction: both buttons take the one `choice` style and the one `choiceText` style, so
 * neither can be the filled call to action beside a link-styled afterthought. Heights are floors,
 * not fixed, so the labels wrap and grow at the largest Dynamic Type sizes.
 */
export const makeAnalyticsConsentStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: { color: colors.textPrimary },
    link: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', marginTop: Spacing.sm },
    linkText: { color: colors.primary, textDecorationLine: 'underline' },
    choices: { marginTop: Spacing.xl, gap: Spacing.md },
    choice: {
      minHeight: ANALYTICS_CHOICE_MIN_HEIGHT,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      borderRadius: Radius.xl,
      borderWidth: 1.5,
      borderColor: colors.primary,
      backgroundColor: colors.surfaceCard,
      alignItems: 'center',
      justifyContent: 'center',
    },
    choiceText: { color: colors.primary, textAlign: 'center' },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.5 },
  });
