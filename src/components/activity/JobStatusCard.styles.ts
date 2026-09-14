import { StyleSheet } from 'react-native';
import { FontFamilies, type ThemedTypography } from '../../design-tokens/typography';
import { Radius, Shadow, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ThemedTypography,
) =>
  StyleSheet.create({
    statusCard: {
      borderRadius: Radius.xl,
      padding: Spacing.lg,
      backgroundColor: colors.surfaceCard,
      ...Shadow.cardWarm,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      overflow: 'hidden',
    },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    copy: { flex: 1 },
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
      gap: Spacing.sm,
    },
    // GOO-446: serif floor — DM Serif at 19 was doing body work; title3 is
    // the smallest serif cut (20/24). Deliberate 1pt growth, pin updated.
    statusHeadline: {
      fontFamily: type.title3.fontFamily,
      fontSize: type.title3.fontSize,
      color: colors.textPrimary,
      lineHeight: type.title3.lineHeight,
      flexShrink: 1,
    },
    // Counts and timers tick in place: tabular figures keep them from jittering.
    statusPct: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 12.5,
      color: colors.textMuted,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    statusSub: { fontSize: 12.5, color: colors.textMuted, marginTop: Spacing.xs / 2 },
    elapsedBlock: { alignItems: 'flex-end' },
    elapsedLabel: { fontFamily: FontFamilies.sans, fontSize: 11, color: colors.textMuted, fontWeight: '500' },
    elapsedValue: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 13,
      color: colors.textPrimary,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    overallTrack: {
      height: 5,
      borderRadius: 3,
      marginTop: Spacing.md,
      backgroundColor: colors.hairline,
      overflow: 'hidden',
    },
    overallFill: { height: 5, borderRadius: 3 },
  });
