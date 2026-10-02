import { StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import type { ThemedTypography } from '../../design-tokens/typography';

/** How far the card rises as it fades in, when Reduce Motion is off. */
export const ENTRANCE_RISE = Spacing.sm;

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ThemedTypography,
) =>
  StyleSheet.create({
    // The insight card's margins, so the column under the greeting keeps one edge.
    card: {
      marginHorizontal: Spacing.xl,
      marginTop: Spacing.lg,
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderWidth: 1,
      borderColor: `${colors.accent}33`,
    },
    // The open target: everything but the dismiss control, never under HitTarget.
    body: {
      flex: 1,
      minHeight: HitTarget,
      padding: Spacing.lg,
      paddingRight: 0,
      borderRadius: Radius.lg,
    },
    bodyPressed: {
      backgroundColor: colors.surfacePressed,
    },
    eyebrowRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginBottom: Spacing.xs,
    },
    eyebrow: {
      ...type.captionLabel,
      color: colors.textSecondary,
      flexShrink: 1,
    },
    title: {
      ...type.title3,
      color: colors.textPrimary,
    },
    // No numberOfLines on any line: at a large text size they wrap rather than truncate.
    line: {
      ...type.callout,
      marginTop: Spacing.xs,
      color: colors.textSecondary,
    },
    pending: {
      ...type.footnote,
      marginTop: Spacing.sm,
      color: colors.textMuted,
    },
    // A sibling of the body, not inside it, so VoiceOver reaches it as its own control.
    dismiss: {
      width: HitTarget,
      height: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Spacing.xs,
      marginRight: Spacing.xs,
      borderRadius: HitTarget / 2,
    },
    dismissPressed: {
      backgroundColor: colors.surfacePressed,
    },
  });
