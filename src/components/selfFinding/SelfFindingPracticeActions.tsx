import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { SELF_FINDING_COPY } from './selfFindingCopy';

interface SelfFindingPracticeActionsProps {
  onAnother: () => void;
  onDone: () => void;
}

/**
 * Under the question (GOO-706): another question, or on to the optional close. Two neutral pills
 * of equal weight, so neither reads as the step the user should take.
 */
export function SelfFindingPracticeActions({ onAnother, onDone }: SelfFindingPracticeActionsProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.row}>
      <TouchableOpacity
        activeOpacity={ActiveOpacity}
        onPress={onAnother}
        accessibilityRole="button"
        accessibilityHint={SELF_FINDING_COPY.anotherPromptHint}
        style={styles.pill}
      >
        <Text style={[type.subheadline, styles.label]}>{SELF_FINDING_COPY.anotherPrompt}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        activeOpacity={ActiveOpacity}
        onPress={onDone}
        accessibilityRole="button"
        accessibilityHint={SELF_FINDING_COPY.doneHint}
        style={styles.pill}
      >
        <Text style={[type.subheadline, styles.label]}>{SELF_FINDING_COPY.done}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.lg },
    // VisitButton's neutral pill.
    pill: {
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    // Sized by type.subheadline, so it follows the in-app text size. A bare fontWeight falls back
    // to the system font; pair it with the bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textPrimary },
  });
