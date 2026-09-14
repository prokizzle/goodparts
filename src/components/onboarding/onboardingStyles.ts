import { StyleSheet } from 'react-native';
import { Radius, Shadow, Spacing } from '../../design-tokens/spacing';
import type { ThemeColors } from '../../design-tokens/colors';
import type { ThemedTypography } from '../../design-tokens/typography';

/** Scroll clearance under the CTA so it can travel above the home indicator. A layout
 *  measurement, not a spacing-scale step — named so it is not mistaken for one. */
export const ONBOARDING_BOTTOM_CLEARANCE = 160;
/** Visual height of the primary CTA (already clear of HitTarget on both platforms). */
export const ONBOARDING_CTA_HEIGHT = 54;
/** Diameter of the radio disc on choice cards. */
export const ONBOARDING_RADIO_SIZE = 22;

/**
 * The chrome every onboarding step shares: the scroll body, the primary CTA and the
 * radio-card picker. Previously pasted into six components, each with its own
 * hand-made `boxShadow` string and a light-only rgba radio ring.
 *
 * One accent per view: `primary` is the only accent (CTA, selection, punctuation).
 * The CTA shadow is the Shadow.card token, not a bespoke boxShadow.
 */
export const makeOnboardingStyles = (colors: ThemeColors, type: ThemedTypography) =>
  StyleSheet.create({
    screen: { padding: Spacing.xxxl, paddingBottom: ONBOARDING_BOTTOM_CLEARANCE },
    headline: { marginTop: Spacing.sm },
    subCopy: { marginTop: Spacing.sm, color: colors.textSecondary },
    list: { marginTop: Spacing.xxl, gap: Spacing.md },
    cta: {
      marginTop: Spacing.xxxl,
      height: ONBOARDING_CTA_HEIGHT,
      borderRadius: Radius.xl,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadow.card,
    },
    ctaText: { fontFamily: type.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
    /** Decorative trailing punctuation on a display headline, tinted with the view's one accent. */
    accentMark: { color: colors.primary },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      padding: Spacing.lg,
      borderRadius: Radius.lg,
      backgroundColor: colors.surfaceCard,
      borderWidth: 1,
      borderColor: colors.hairline,
    },
    cardSelected: { borderColor: colors.primary, backgroundColor: `${colors.primary}08` },
    radio: {
      width: ONBOARDING_RADIO_SIZE,
      height: ONBOARDING_RADIO_SIZE,
      borderRadius: ONBOARDING_RADIO_SIZE / 2,
      borderWidth: 1.5,
      borderColor: colors.hairlineStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  });

export type OnboardingStyles = ReturnType<typeof makeOnboardingStyles>;
