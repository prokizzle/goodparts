import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';

export interface LetterChoice {
  readonly key: string;
  readonly label: string;
}

interface LetterChoiceGroupProps {
  /** The group's name for a screen reader: the question it answers. */
  label: string;
  choices: readonly LetterChoice[];
  value: string | null;
  /** Read-only while a save or a take holds the letter. */
  locked: boolean;
  onPick: (key: string) => void;
  hint?: string;
}

/**
 * One choice of several in the unsent-letter flow (GOO-787): who the letter is to, which part or
 * person, and how it is written. The Visit's stance chips (VisitStancePicker) in one tone, so no
 * choice reads as the one to make, and the chosen one is marked by its outline alone.
 */
export function LetterChoiceGroup({ label, choices, value, locked, onPick, hint }: LetterChoiceGroupProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
      {choices.map((choice) => {
        const checked = value === choice.key;
        return (
          <TouchableOpacity
            key={choice.key}
            activeOpacity={ActiveOpacity}
            onPress={() => onPick(choice.key)}
            disabled={locked}
            accessibilityRole="radio"
            accessibilityLabel={choice.label}
            accessibilityHint={hint}
            accessibilityState={{ checked, disabled: locked }}
            style={[styles.chip, checked && styles.chipChecked, locked && styles.chipLocked]}
          >
            <Text style={[type.callout, styles.text, checked && styles.textChecked]}>{choice.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    group: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md },
    chip: {
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairlineStrong,
      backgroundColor: colors.surfaceCard,
    },
    chipChecked: { borderColor: colors.textPrimary, backgroundColor: colors.surface },
    chipLocked: { opacity: 0.6 },
    // Sized by type.callout, so the words follow the in-app text size. A bare fontWeight falls
    // back to the system font; pair it with the loaded bold face (GOO-502).
    text: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textSecondary },
    textChecked: { color: colors.textPrimary },
  });
