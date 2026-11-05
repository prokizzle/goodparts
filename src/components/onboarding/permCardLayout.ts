import type { TextStyle, ViewStyle } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { stacksRowValue } from '../settings/settingsRowLayout';

/** The widest the "unavailable" note may grow beside the card text, at standard sizes. */
export const UNAVAILABLE_MAX_WIDTH = 118;

export interface PermCardLayout {
  /** True at accessibility text sizes: the control sits under the icon and text. */
  stacked: boolean;
  card: ViewStyle;
  /** The icon tile and the text column: side by side, or the icon above the text when stacked. */
  head: ViewStyle;
  /** The title and the Required badge. Stacked, it wraps so the badge takes its own line. */
  titleRow: ViewStyle;
  title: TextStyle;
  unavailableText: TextStyle;
}

/**
 * Lays out one onboarding permission card for the OS font scale (goodparts-5kdf).
 *
 * The card was a fixed row: icon, text, then the Continue pill. At AX3 the title and its
 * Required badge kept their width and ran under the pill. From the accessibility sizes the
 * card stacks, as settings rows do (goodparts-v7i): the icon, then the text at the card's
 * full width (beside the icon, "Notifications" still broke mid-word), then the control,
 * all left-aligned. The title row wraps there, so the badge drops to its own line. Below
 * the accessibility sizes the layout is exactly as before.
 */
export function permCardLayout(fontScale: number): PermCardLayout {
  const stacked = stacksRowValue(fontScale);
  if (stacked) {
    return {
      stacked,
      card: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.md },
      head: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.md, alignSelf: 'stretch' },
      titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm },
      title: { flexShrink: 1 },
      unavailableText: { textAlign: 'left' },
    };
  }
  return {
    stacked,
    card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, flex: 1 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    title: {},
    unavailableText: { flexShrink: 1, textAlign: 'right', maxWidth: UNAVAILABLE_MAX_WIDTH },
  };
}
