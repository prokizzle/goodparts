import { StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FontFamilies, Tracking, type ThemedTypography } from '../../design-tokens/typography';

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ThemedTypography,
) =>
  StyleSheet.create({
    insightCard: {
      marginHorizontal: 18,
      padding: 18,
      overflow: 'hidden',
    },
    // GOO-451: opacity lives inline in the component (insightGlowAlpha) — it is
    // per-scheme, and a hardcoded value here silently overrode/duplicated it.
    insightGlow: {
      position: 'absolute',
      top: -36,
      right: -30,
      width: 146,
      height: 146,
      borderRadius: 73,
    },
    insightLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 9,
    },
    insightGlyphWrap: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
    },
    insightEyebrow: {
      fontFamily: type.captionBold.fontFamily,
      fontSize: 11,
      fontWeight: '700',
      // GOO-446: 1 → 1.2 (Tracking.wide), the deliberate sub-pixel merge.
      letterSpacing: Tracking.wide,
      textTransform: 'uppercase',
    },
    insightTitle: {
      fontFamily: type.title2.fontFamily,
      fontSize: 21,
      lineHeight: 25,
      color: colors.textPrimary,
    },
    insightBody: {
      marginTop: 9,
      fontSize: 13.5,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
      marginTop: 12,
    },
    readLink: {
      minHeight: 30,
      marginLeft: 'auto',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1,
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
