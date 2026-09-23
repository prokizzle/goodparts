import { StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { FontFamilies, Typography, type ThemedTypography } from '../../design-tokens/typography';

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ThemedTypography,
) =>
  StyleSheet.create({
    insightCard: {
      marginHorizontal: Spacing.xl,
      padding: Spacing.xl,
    },
    insightLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginBottom: Spacing.sm,
    },
    insightGlyphWrap: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // The title step of the scale, the one for a screen's primary item: the insight leads
    // home. Fixed at any text scale, as before, so it stays under the 36pt greeting.
    insightTitle: {
      fontFamily: type.title.fontFamily,
      fontSize: Typography.title.fontSize,
      lineHeight: Typography.title.lineHeight,
      color: colors.textPrimary,
    },
    insightBody: {
      marginTop: Spacing.sm,
      fontSize: 13.5,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.md,
    },
    readLink: {
      minHeight: HitTarget,
      marginLeft: 'auto',
      flexDirection: 'row',
      alignItems: 'center',
    },
    // GOO-438: link-like label — accentDeep measured 2.82:1 on the light
    // surface, so the "Read" affordance reads in accentText.
    readLinkText: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 13,
      fontWeight: '700',
      color: colors.accentText,
    },
  });
