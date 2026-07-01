import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Typography } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';
import { GoodPartsIcon } from '../../GoodPartsIcon';

interface RecordHeroIdleProps {
  /** The gentle prompt (server prompt or the local fallback nudge). */
  promptText: string;
  /** True when `promptText` is a real server prompt (vs the fallback) — gates the
   *  "speak freely" opt-out and the eyebrow copy. */
  isServerPrompt: boolean;
  /** Record the shown prompt (attaches its id when a server prompt). */
  onPress: () => void;
  /** Record a free, prompt-less entry ("or just speak freely"). */
  onRecordFree: () => void;
}

export function RecordHeroIdle({ promptText, isServerPrompt, onPress, onRecordFree }: RecordHeroIdleProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.recordContent}>
      <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>
        {isServerPrompt ? 'A GENTLE PROMPT' : "WHAT'S HERE RIGHT NOW?"}
      </Text>
      <Text style={styles.promptHeadline}>{promptText}</Text>
      <TouchableOpacity
        onPress={onPress}
        style={styles.recordOrb}
        activeOpacity={0.86}
        accessibilityLabel={isServerPrompt ? 'Record a response to this prompt' : 'Start recording'}
        accessibilityRole="button"
      >
        <GoodPartsIcon name="micFill" size={26} color={colors.white} />
      </TouchableOpacity>
      {isServerPrompt && (
        <TouchableOpacity
          onPress={onRecordFree}
          activeOpacity={0.7}
          style={styles.freeLink}
          accessibilityLabel="Record a free entry instead"
          accessibilityRole="button"
        >
          <Text style={styles.freeLinkText}>or just speak freely →</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    recordContent: {
      alignItems: 'center',
    },
    promptHeadline: {
      fontFamily: Typography.title2.fontFamily,
      fontSize: 19,
      lineHeight: 25,
      color: colors.textPrimary,
      textAlign: 'center',
      marginTop: 6,
      marginBottom: 18,
    },
    recordOrb: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: colors.accentDeep,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.accentDeep,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.28,
      shadowRadius: 14,
    },
    freeLink: {
      minHeight: 28,
      marginTop: 14,
      justifyContent: 'center',
    },
    freeLinkText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
  });
