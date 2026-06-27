import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface ThreadPromptCardProps {
  onPress: () => void;
  /** Personalized prompt text; falls back to a gentle default. */
  prompt?: string;
}

export function ThreadPromptCard({ onPress, prompt }: ThreadPromptCardProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.threadPrompt}
      activeOpacity={0.74}
      accessibilityLabel="Start a reflection from a prompt"
      accessibilityRole="button"
    >
      <View style={styles.threadIcon}>
        <GoodPartsIcon name="lightbulb" size={14} color={colors.accentDeep} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.threadEyebrow}>A GENTLE PROMPT</Text>
        <Text style={styles.threadTitle} numberOfLines={3}>
          {prompt ?? "What's asking for your attention right now?"}
        </Text>
      </View>
      <GoodPartsIcon name="chevronRight" size={16} color={colors.textMuted} />
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
  threadPrompt: {
    minHeight: 72,
    marginHorizontal: 18,
    padding: 14,
    borderRadius: 14,
    backgroundColor: `${colors.accent}18`,
    borderWidth: 0.5,
    borderColor: `${colors.accent}38`,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  threadIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: `${colors.accent}24`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadEyebrow: {
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.accentDeep,
    letterSpacing: 1,
  },
  threadTitle: {
    marginTop: 4,
    fontFamily: Typography.title2.fontFamily,
    fontSize: 16,
    lineHeight: 21,
    color: colors.textPrimary,
  },
});
