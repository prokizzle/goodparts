import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon, GoodPartsIconName } from '../GoodPartsIcon';

interface EmptyPromptProps {
  text: string;
  icon?: GoodPartsIconName;
  /**
   * Omit for a purely informational prompt. It then renders as plain text rather
   * than a button, so a screen reader does not offer an action that isn't there.
   */
  onPress?: () => void;
}

export function EmptyPrompt({ text, icon = 'mic', onPress }: EmptyPromptProps) {
  const { colors } = useTheme();
  const body = (
    <>
      <GoodPartsIcon name={icon} size={15} color={colors.textMuted} />
      <Text style={[styles.emptyPromptText, { color: colors.textSecondary }]}>{text}</Text>
    </>
  );

  if (!onPress) return <View style={styles.emptyPrompt}>{body}</View>;

  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.emptyPrompt}
      activeOpacity={0.74}
      accessibilityRole="button"
    >
      {body}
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
  },
});
