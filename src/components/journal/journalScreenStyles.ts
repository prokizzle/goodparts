import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../design-tokens/colors';

export const makeJournalScreenStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    // The home top bar (logo + activity/settings/Pro + live processing ring) is
    // pinned above the feed rather than scrolling away with the header, so app
    // nav + the in-flight indicator stay reachable while reading a long feed
    // (GOO-321). It owns the safe-area top inset; the list drops it.
    fixedHeader: {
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
