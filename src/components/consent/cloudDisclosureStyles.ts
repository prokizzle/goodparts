import { StyleSheet } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import type { ThemeColors } from '../../design-tokens/colors';
import { modalTopInset } from '../primitives/modalTopInset';

/** `https://goodparts.ai/x` reads as `goodparts.ai/x`, the form the full text itself quotes. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/**
 * The sheet's padding plus the safe area a page sheet needs, so its first and last lines clear
 * both. Every consent sheet is a pageSheet: the top inset applies on Android only (goodparts-acg).
 */
export function sheetInsetPadding(insets: { top: number; bottom: number }) {
  return { paddingTop: Spacing.xxl + modalTopInset(insets.top, 'pageSheet'), paddingBottom: Spacing.xxl + insets.bottom };
}

export const makeCloudDisclosureStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    title: { color: colors.textPrimary, marginBottom: Spacing.sm },
    summary: { color: colors.textSecondary },
    // A link, not a button: underlined text in the brand colour, with a full-size touch target.
    link: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start' },
    linkText: { color: colors.primary, textDecorationLine: 'underline' },
    fullHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.sm },
    close: {
      minHeight: HitTarget,
      minWidth: HitTarget,
      justifyContent: 'center',
      paddingHorizontal: Spacing.xs,
      borderRadius: Radius.sm,
    },
    closeText: { color: colors.primary },
    fullTitle: { color: colors.textPrimary, marginBottom: Spacing.md },
    fullBody: { color: colors.textSecondary },
    pressed: { opacity: 0.6 },
    sheet: { flex: 1, backgroundColor: colors.surfaceOverlay },
    sheetContent: { paddingHorizontal: Spacing.xxl },
  });
