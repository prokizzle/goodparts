import { StyleSheet } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

type Colors = ReturnType<typeof useTheme>['colors'];

export const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      // GOO-442: the shared scrim token.
      backgroundColor: colors.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xxl,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      borderRadius: Radius.xxl,
      padding: Spacing.xxl,
      // GOO-442: the one modal-panel fill — in dark this is a visible lift
      // above the card, which the scrim alone cannot provide.
      backgroundColor: colors.surfaceOverlay,
    },
    title: { marginBottom: Spacing.sm },
    // GOO-443: no lineHeight override — type.body carries the SCALED line box;
    // a fixed 22 clipped descenders on every line at the largest text step.
    body: { marginBottom: Spacing.xxl },
    primaryBtn: {
      height: 52,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryText: { fontFamily: FontFamilies.sansBold, fontSize: 15, fontWeight: '700' },
    secondaryBtn: {
      minHeight: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Spacing.sm,
    },
    secondaryText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600' },
  });
