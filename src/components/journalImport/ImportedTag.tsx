import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { IMPORT_COPY } from './journalImportCopy';

/**
 * The line that marks an entry as imported past writing (GOO-784, GOO-621), on its feed card and on
 * entry detail, so it is never mistaken for something the person lived and recorded here.
 */
export function ImportedTag({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.row, style]}>
      <GoodPartsIcon name="book" size={13} color={colors.textSecondary} />
      <Text style={[type.chipLabel, styles.text, { color: colors.textSecondary }]} numberOfLines={1}>
        {IMPORT_COPY.importedTag}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  // Sized by type.chipLabel, so it follows the in-app text size; bold face paired (GOO-502).
  text: { flexShrink: 1, fontFamily: FontFamilies.sansBold, fontWeight: '600' },
});
