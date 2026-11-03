import { StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { type ThemedTypography } from '../design-tokens/typography';
import { Radius, Shadow, Spacing, HitTarget } from '../design-tokens/spacing';

type Colors = ReturnType<typeof useTheme>['colors'];

export const makeStyles = (colors: Colors, type: ThemedTypography) =>
  StyleSheet.create({
    trigger: {
      // HitTarget (44) in both axes. The glyph is small; the target must not be.
      width: HitTarget,
      height: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    triggerGlyph: {
      ...type.headline,
      color: colors.textSecondary,
      // The three dots sit high in their line box; nudge them onto the optical centre.
      lineHeight: type.headline.fontSize,
    },
    container: {
      flex: 1,
      // Anchored to the bottom: the menu is opened from the top-right, but a sheet within
      // thumb reach is easier to act on than one under the finger that opened it.
      justifyContent: 'flex-end',
    },
    // A sibling behind the sheet (goodparts-rmr), filling the screen so a tap anywhere
    // outside the sheet lands on it.
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      // GOO-442: the shared scrim token — heavier in dark, where 45% black
      // barely dimmed the near-black canvas.
      backgroundColor: colors.scrim,
    },
    sheet: {
      // GOO-442: the one modal-panel fill. `surface` receded BELOW the light
      // canvas (a sheet "above the screen" painted darker than the screen).
      backgroundColor: colors.surfaceOverlay,
      borderTopLeftRadius: Radius.lg,
      borderTopRightRadius: Radius.lg,
      paddingVertical: Spacing.sm,
      // Never taller than half the screen, so the content behind stays visible and the
      // sheet still reads as a menu over a screen rather than a new screen.
      maxHeight: '50%',
      ...Shadow.hero,
    },
    // The sheet's only child. A ScrollView defaults to flexGrow 1, and under Yoga's default
    // stretch errata that filled the 50% cap even with two rows (GOO-1008). 0 makes the sheet
    // hug its rows; the default flexShrink 1 still caps a long menu at 50% and scrolls it.
    scroll: { flexGrow: 0 },
    row: {
      minHeight: HitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.sm,
    },
    rowLabel: {
      ...type.body,
      color: colors.textPrimary,
    },
    /** An irreversible action's label (GOO-1040), in the same error ink as the part delete row. */
    rowLabelDestructive: {
      ...type.body,
      color: colors.errorText,
    },
    /** Marks a field the model wrote, so provenance is visible before it is copied. */
    rowBadge: {
      ...type.caption,
      color: colors.textMuted,
    },
    shareRow: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.hairline,
      marginTop: Spacing.xs,
    },
    shareLabel: {
      ...type.body,
      color: colors.primary,
    },
  });
