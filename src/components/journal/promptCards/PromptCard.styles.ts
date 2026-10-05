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

/** Record's fill: the accent at 14% alpha (0x24) under an accentText label. The prompt detail
 *  screen's full-width Record wears it too, so the card's pill and that button read as one
 *  control. */
export function recordPillFill(accent: string): string {
  return `${accent}24`;
}

/** Lifts the menu's HitTarget-tall trigger so its glyph centres on the headline's first line.
 *  The card's top padding is taller than the lift, so the trigger stays inside the card. */
const MENU_TOP_NUDGE = -(HitTarget - HEADLINE_LINE_HEIGHT) / 2;

/** Pulls the trigger's lower half back in by the same amount, so the menu's wrapper takes one
 *  headline line of height in the row. The body is always taller than that, so the row is as
 *  tall as the body on a server card and on a local card alike, and the two cards' provenance
 *  lines and Record buttons sit at the same height. */
const MENU_BOTTOM_TUCK = MENU_TOP_NUDGE;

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
    // The body (question and provenance), with the menu (server prompts only) at its trailing
    // edge.
    bodyRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    // The card's open target: the question and where it comes from, never under HitTarget.
    body: {
      flex: 1,
      minHeight: HitTarget,
    },
    menu: {
      marginTop: MENU_TOP_NUDGE,
      marginBottom: MENU_BOTTOM_TUCK,
    },
    // GOO-911: marks a prompt that arrived since Home was last seen. Record's tint and ink, so
    // it reads as part of the card rather than as a badge competing with it.
    newChip: {
      alignSelf: 'flex-start',
      marginBottom: Spacing.xs,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 2,
      borderRadius: Radius.pill,
      backgroundColor: recordPillFill(colors.accent),
    },
    newChipLabel: {
      ...type.badgeLabel,
      color: colors.accentText,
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
    quoteBack: {
      ...type.body,
      marginTop: Spacing.sm,
      paddingLeft: Spacing.md,
      borderLeftWidth: 2,
      borderLeftColor: colors.hairline,
      color: colors.textSecondary,
    },
    quoteSource: {
      alignSelf: 'flex-start',
      marginTop: Spacing.sm,
      minHeight: HitTarget,
      justifyContent: 'center',
    },
    quoteSourceLabel: {
      ...type.microWide,
      color: colors.accentText,
    },
    // A fill change rather than an opacity nudge, the same press language as the surfaces
    // (GOO-440).
    bodyPressed: {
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
      backgroundColor: recordPillFill(colors.accent),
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
