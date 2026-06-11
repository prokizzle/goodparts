import { StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';

export const journalScreenStyles = StyleSheet.create({
  backgroundWash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 330,
    backgroundColor: `${Colors.accent}14`,
  },
  threadSpacer: {
    marginTop: 12,
  },
  bottomSpacer: {
    height: 26,
  },
});
