import { Pressable, StyleSheet, Text } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface SpeakFreelyRowProps {
  /** Called with null: a free take answers no prompt and has no subject. */
  onRecord: (option: null) => void;
  /** No mic access yet, or a take is live. During a take the record call is a stop toggle,
   *  so an enabled row would end the take; RecordingSheet owns stop. */
  disabled: boolean;
}

/** Recording without a prompt, always one tap from the home tab. */
export function SpeakFreelyRow({ onRecord, disabled }: SpeakFreelyRowProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const ink = disabled ? colors.textMuted : colors.textSecondary;
  return (
    <Pressable
      onPress={() => onRecord(null)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityHint="Records without a question"
      style={({ pressed }) => [styles.row, disabled && styles.rowDisabled, pressed && styles.rowPressed]}
    >
      <GoodPartsIcon name="mic" size={16} color={ink} />
      <Text style={[styles.label, { color: ink }]}>Or just speak freely</Text>
    </Pressable>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // An open, dashed slot rather than another card: it answers no question, so it should
    // not read as one more prompt in the list above it.
    row: {
      minHeight: HitTarget,
      marginHorizontal: Spacing.xl,
      marginTop: Spacing.md,
      paddingHorizontal: Spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderRadius: Radius.lg,
      borderColor: colors.hairlineStrong,
    },
    rowDisabled: {
      borderColor: colors.hairline,
    },
    // A fill change, the surfaces' press language (GOO-440).
    rowPressed: {
      backgroundColor: colors.surfacePressed,
    },
    label: {
      // A bare fontWeight falls back to the system font; pair it with the loaded bold face
      // (GOO-502).
      fontFamily: FontFamilies.sansBold,
      fontSize: 14,
      fontWeight: '600',
    },
  });
