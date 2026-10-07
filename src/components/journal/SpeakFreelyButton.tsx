import { Pressable, StyleSheet, Text } from 'react-native';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { SPEAK_FREELY_HEIGHT, SPEAK_FREELY_ICON_SIZE, speakFreelyPillColors } from './speakFreelyStyle';

interface SpeakFreelyButtonProps {
  /** Called with null: a free take answers no prompt and has no subject. */
  onRecord: (option: null) => void;
  /** No mic access yet, or a take is live. During a take the record call is a stop toggle,
   *  so an enabled button would end the take; RecordingSheet owns stop. */
  disabled: boolean;
}

/**
 * Recording without a prompt, always one tap from the home tab, and home's primary control
 * (GOO-977): a full-width solid pill under the prompt cards. It replaced a dashed outline that
 * read as a placeholder beside three equal-weight text rows.
 */
export function SpeakFreelyButton({ onRecord, disabled }: SpeakFreelyButtonProps) {
  const { colors, type } = useTheme();
  return (
    <Pressable
      onPress={() => onRecord(null)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel="Speak freely"
      accessibilityHint="Records without a question"
      style={({ pressed }) => [styles.pill, { backgroundColor: speakFreelyPillColors(colors, { disabled, pressed }).fill }]}
    >
      {({ pressed }) => {
        const { ink } = speakFreelyPillColors(colors, { disabled, pressed });
        return (
          <>
            <GoodPartsIcon name="micFill" size={SPEAK_FREELY_ICON_SIZE} color={ink} />
            <Text style={[type.headline, { color: ink }]}>Speak freely</Text>
          </>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Stretches across the column the cards above share (Spacing.xl each side), and sits a clear
  // 24pt under them so it reads as its own control rather than one more card.
  pill: {
    minHeight: SPEAK_FREELY_HEIGHT,
    marginHorizontal: Spacing.xl,
    marginTop: Spacing.xxl,
    paddingHorizontal: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.pill,
  },
});
