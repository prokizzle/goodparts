import { StyleSheet } from 'react-native';
import { useTheme } from '../../../theme/ThemeContext';
import { HitTarget, Radius, Spacing, hitSlopToReach } from '../../../design-tokens/spacing';
import { FontFamilies, type ThemedTypography } from '../../../design-tokens/typography';

/** The Record pill's drawn height. Compact on purpose: a list of cards each carrying a
 *  64pt orb would read as a stack of competing calls to action. */
export const RECORD_BUTTON_HEIGHT = 36;

/** Extends the pill's touch area to the platform minimum without drawing it any larger. */
export const RECORD_HIT_SLOP = hitSlopToReach(HitTarget, RECORD_BUTTON_HEIGHT);

const HEADLINE_LINE_HEIGHT = 25;

/** Lifts the menu's HitTarget-tall trigger so its glyph centres on the headline's first line.
 *  The card's top padding is taller than the lift, so the trigger stays inside the card. */
const MENU_TOP_NUDGE = -(HitTarget - HEADLINE_LINE_HEIGHT) / 2;

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ThemedTypography,
) =>
  StyleSheet.create({
    list: {
      marginTop: Spacing.lg,
      gap: Spacing.md,
    },
    // Same horizontal margin as the insight card above, so the column reads as one edge.
    // Ordinary top padding: the headline is the first row, so a server prompt's card and a
    // local prompt's card start their questions at the same height.
    card: {
      marginHorizontal: Spacing.xl,
      padding: Spacing.lg,
    },
    // The question, with the menu (server prompts only) at its trailing edge.
    headlineRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    headlineSlot: {
      flex: 1,
    },
    menu: {
      marginTop: MENU_TOP_NUDGE,
    },
    headline: {
      fontFamily: type.title2.fontFamily,
      fontSize: 19,
      lineHeight: HEADLINE_LINE_HEIGHT,
      color: colors.textPrimary,
    },
    // Under the question, where the spec puts it.
    provenance: {
      ...type.microWide,
      marginTop: Spacing.sm,
      color: colors.textSecondary,
    },
    // A fill change rather than an opacity nudge, the same press language as the surfaces
    // (GOO-440).
    headlinePressed: {
      backgroundColor: colors.surfacePressed,
      borderRadius: Radius.sm,
    },
    actions: {
      flexDirection: 'row',
      marginTop: Spacing.md,
    },
    // A tinted pill in the AA ink, not a filled accent button: white on accentDeep is
    // 3.8:1 in light mode, under AA for a text label (GOO-437 measured the orb's icon only).
    recordButton: {
      height: RECORD_BUTTON_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      backgroundColor: `${colors.accent}24`,
    },
    recordButtonDisabled: {
      backgroundColor: colors.hairline,
    },
    recordLabel: {
      // A bare fontWeight falls back to the system font; pair it with the loaded bold face
      // (GOO-502).
      fontFamily: FontFamilies.sansBold,
      fontSize: 14,
      fontWeight: '600',
      color: colors.accentText,
    },
    recordLabelDisabled: {
      color: colors.textMuted,
    },
  });
