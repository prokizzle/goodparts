import type { TextStyle, ViewStyle } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { stacksRowValue } from '../settings/settingsRowLayout';

/** The widest the "unavailable" note may grow beside the card text, at standard sizes. */
export const UNAVAILABLE_MAX_WIDTH = 118;

/** The icon tile's side, in points. */
export const ICON_TILE = 40;

/**
 * Advance widths at a font scale of 1, from the DMSans Bold font file: the longest word in a
 * card title ("Notifications", headline 17pt, 107.9) and the pill's "Continue" (11pt, 49.6).
 * Text scales linearly with the OS font scale, so the width needed at any size is these times
 * the scale.
 */
export const LONGEST_TITLE_WORD_WIDTH = 108;
export const CONTINUE_LABEL_WIDTH = 50;

/** Room kept beyond the measured word, so a rounding difference never breaks it mid-word. */
const TITLE_SLACK = 4;

/** Everything across the screen that is not the text column, in the row layout. */
const ROW_CHROME =
  2 * Spacing.xxxl + // the onboarding screen's side padding
  2 * Spacing.lg + // the card's padding
  2 * 0.5 + // the card's hairline border
  ICON_TILE +
  Spacing.md + // icon to text
  Spacing.md + // text to control
  2 * Spacing.md; // the pill's own side padding

/** The text column's width beside the icon and the Continue pill, in points. */
export function rowTextColumnWidth(windowWidth: number, fontScale: number): number {
  return windowWidth - ROW_CHROME - CONTINUE_LABEL_WIDTH * fontScale;
}

/**
 * Whether the card should stack: at the accessibility sizes, as settings rows do, or whenever
 * the text column beside the pill is too narrow for the longest title word, which would
 * otherwise break mid-word ("Notificatio / ns" on an iPhone SE at xxxLarge). An unknown width
 * or scale keeps the row layout.
 *
 * The title is `type.headline`, which the in-app text size (Settings › Display, `textScale`)
 * scales on top of the OS font scale. The pill's label is a fixed 11pt, so only the OS scale
 * sizes it. The text size is saved on the device and still applies when onboarding comes back
 * after a data deletion.
 */
export function stacksPermCard(fontScale: number, windowWidth: number, textScale = 1): boolean {
  if (stacksRowValue(fontScale)) return true;
  if (![fontScale, windowWidth, textScale].every(Number.isFinite)) return false;
  const titleWordWidth = LONGEST_TITLE_WORD_WIDTH * fontScale * textScale;
  return rowTextColumnWidth(windowWidth, fontScale) < titleWordWidth + TITLE_SLACK;
}

export interface PermCardLayout {
  /** True when the control sits under the icon and text. */
  stacked: boolean;
  card: ViewStyle;
  /** The icon tile and the text column: side by side, or the icon above the text when stacked. */
  head: ViewStyle;
  /** The title and the Required badge. Wraps, so the badge takes its own line when it does not fit. */
  titleRow: ViewStyle;
  title: TextStyle;
  unavailableText: TextStyle;
}

/**
 * Lays out one onboarding permission card for the OS font scale, the window width and the
 * in-app text size (goodparts-5kdf).
 *
 * The card was a fixed row: icon, text, then the Continue pill, and the title row did not
 * wrap. "Microphone" and its Required badge outgrew the text column and the badge ran under
 * the pill: at AX3, and on TestFlight at a large non-AX size too. The overlap is about width,
 * so the title row now wraps at every size and the badge takes its own line only when it
 * does not fit.
 *
 * When the column is too narrow even for the title (stacksPermCard), the card stacks, all
 * left-aligned: the icon, then the text at the card's full width, then the control.
 */
export function permCardLayout(fontScale: number, windowWidth: number, textScale = 1): PermCardLayout {
  const stacked = stacksPermCard(fontScale, windowWidth, textScale);
  const titleRow: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm };
  const title: TextStyle = { flexShrink: 1 };
  if (stacked) {
    return {
      stacked,
      card: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.md },
      head: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.md, alignSelf: 'stretch' },
      titleRow,
      title,
      unavailableText: { textAlign: 'left' },
    };
  }
  return {
    stacked,
    card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, flex: 1 },
    titleRow,
    title,
    unavailableText: { flexShrink: 1, textAlign: 'right', maxWidth: UNAVAILABLE_MAX_WIDTH },
  };
}
