import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface ThreadPromptCardProps {
  onPress: () => void;
  /** Personalized prompt text; falls back to a gentle default. */
  prompt?: string;
}

export function ThreadPromptCard({ onPress, prompt }: ThreadPromptCardProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.threadPrompt}
      activeOpacity={0.74}
      accessibilityLabel="Start a reflection from a prompt"
      accessibilityRole="button"
    >
      <View style={styles.threadIcon}>
        <GoodPartsIcon name="lightbulb" size={14} color={Colors.accentDeep} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.threadEyebrow}>A GENTLE PROMPT</Text>
        <Text style={styles.threadTitle} numberOfLines={3}>
          {prompt ?? "What's asking for your attention right now?"}
        </Text>
      </View>
      <GoodPartsIcon name="chevronRight" size={16} color={Colors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  threadPrompt: {
    minHeight: 72,
    marginHorizontal: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: `${Colors.accent}18`,
    borderWidth: 0.5,
    borderColor: `${Colors.accent}38`,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  threadIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: `${Colors.accent}24`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadEyebrow: {
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 10.5,
    fontWeight: '700',
    color: Colors.accentDeep,
    letterSpacing: 1,
  },
  threadTitle: {
    marginTop: 4,
    fontFamily: Typography.title2.fontFamily,
    fontSize: 16,
    lineHeight: 21,
    color: Colors.textPrimary,
  },
});
