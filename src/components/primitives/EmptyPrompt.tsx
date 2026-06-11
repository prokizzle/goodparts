import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { GoodPartsIcon, GoodPartsIconName } from '../GoodPartsIcon';

interface EmptyPromptProps {
  text: string;
  icon?: GoodPartsIconName;
  onPress: () => void;
}

export function EmptyPrompt({ text, icon = 'mic', onPress }: EmptyPromptProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.emptyPrompt}
      activeOpacity={0.74}
      accessibilityRole="button"
    >
      <GoodPartsIcon name={icon} size={15} color={Colors.textMuted} />
      <Text style={styles.emptyPromptText}>{text}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  emptyPrompt: {
    minHeight: 48,
    marginHorizontal: 18,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(46,59,42,0.16)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  emptyPromptText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.textSecondary,
  },
});
