import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import { makeStyles } from './EntryCompletionCard.styles';
import { TRIAL_ONE_LEFT_DISMISS } from '../paywall/trialRevealCopy';

interface TrialOneLeftNoticeProps {
  /** trialOneLeftLine(staysReadable): the line, with its stays-readable clause when claimable. */
  text: string;
  onDismiss: () => void;
}

/**
 * Home's one-free-entry-left line (GOO-1151), shown once per account after the fourth free entry
 * is admitted. A line, not a modal or a push: nothing to tap but the dismiss control. It wears the
 * completion card's frame so home's one-at-a-time cards read as one family.
 */
export function TrialOneLeftNotice({ text, onDismiss }: TrialOneLeftNoticeProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <PressableSurface style={styles.card}>
      <View style={styles.body} accessible accessibilityLabel={text}>
        <Text style={[styles.line, { marginTop: 0 }]}>{text}</Text>
      </View>
      <Pressable
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel={TRIAL_ONE_LEFT_DISMISS}
        style={({ pressed }) => [styles.dismiss, pressed && styles.dismissPressed]}
      >
        <GoodPartsIcon name="close" size={17} color={colors.textSecondary} />
      </Pressable>
    </PressableSurface>
  );
}
