import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../design-tokens/colors';
import { Spacing } from '../../design-tokens/spacing';

export const makeJournalScreenStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    bottomSpacer: {
      height: Spacing.xxl,
    },
  });
