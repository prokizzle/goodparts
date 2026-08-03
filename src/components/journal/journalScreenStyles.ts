import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../design-tokens/colors';

export const makeJournalScreenStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    backgroundWash: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 330,
      backgroundColor: `${colors.accent}14`,
    },
    bottomSpacer: {
      height: 26,
    },
  });
