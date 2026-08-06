import { StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { Typography } from '../design-tokens/typography';
import { Radius, Shadow, Spacing, HitTarget } from '../design-tokens/spacing';

type Colors = ReturnType<typeof useTheme>['colors'];

export const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    trigger: {
      // HitTarget (44) in both axes. The glyph is small; the target must not be.
      width: HitTarget,
      height: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    triggerGlyph: {
      ...Typography.headline,
      color: colors.textSecondary,
      // The three dots sit high in their line box; nudge them onto the optical centre.
      lineHeight: Typography.headline.fontSize,
    },
    backdrop: {
      flex: 1,
      // Matches TranscriptionConsentModal's backdrop rather than inventing a second
      // scrim value; there is no scrim token to share.
      backgroundColor: 'rgba(0,0,0,0.45)',
      // Anchored to the bottom: the menu is opened from the top-right, but a sheet within
      // thumb reach is easier to act on than one under the finger that opened it.
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: Radius.lg,
      borderTopRightRadius: Radius.lg,
      paddingVertical: Spacing.sm,
      // Never taller than half the screen, so the content behind stays visible and the
      // sheet still reads as a menu over a screen rather than a new screen.
      maxHeight: '50%',
      ...Shadow.hero,
    },
    row: {
      minHeight: HitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.sm,
    },
    rowLabel: {
      ...Typography.body,
      color: colors.textPrimary,
    },
    /** Marks a field the model wrote, so provenance is visible before it is copied. */
    rowBadge: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    shareRow: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.hairline,
      marginTop: Spacing.xs,
    },
    shareLabel: {
      ...Typography.body,
      color: colors.primary,
    },
  });
