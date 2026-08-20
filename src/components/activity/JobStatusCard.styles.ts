import { StyleSheet } from 'react-native';
import { FontFamilies, type ThemedTypography } from '../../design-tokens/typography';
import { Radius } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

// `type` defaults to the unscaled themed set because JobStatusCard.tsx still
// calls makeStyles(colors); once it passes `type` from useTheme() the default
// can be dropped (GOO-435).
export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ThemedTypography,
) =>
  StyleSheet.create({
    statusCard: {
      borderRadius: Radius.xl,
      padding: 16,
      backgroundColor: colors.surfaceCard,
      shadowColor: '#2e3b2a',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.06,
      shadowRadius: 16,
      elevation: 3,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      overflow: 'hidden',
    },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    statusIcon: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headlineRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
    },
    // GOO-446: serif floor — DM Serif at 19 was doing body work; title3 is
    // the smallest serif cut (20/24). Deliberate 1pt growth, pin updated.
    statusHeadline: {
      fontFamily: type.title3.fontFamily,
      fontSize: type.title3.fontSize,
      color: colors.textPrimary,
      lineHeight: type.title3.lineHeight,
    },
    statusPct: { fontFamily: FontFamilies.sansBold, fontSize: 12.5, color: colors.textMuted, fontWeight: '600' },
    statusSub: { fontSize: 12.5, color: colors.textMuted, marginTop: 2 },
    elapsedBlock: { alignItems: 'flex-end' },
    elapsedLabel: { fontFamily: FontFamilies.sans, fontSize: 11, color: colors.textMuted, fontWeight: '500' },
    elapsedValue: { fontFamily: FontFamilies.sansBold, fontSize: 13, color: colors.textPrimary, fontWeight: '600' },
    overallTrack: {
      height: 5,
      borderRadius: 3,
      marginTop: 13,
      backgroundColor: 'rgba(46,59,42,0.07)',
      overflow: 'hidden',
    },
    overallFill: { height: 5, borderRadius: 3 },
  });
