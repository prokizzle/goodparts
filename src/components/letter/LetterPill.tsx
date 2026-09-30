import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';

interface LetterPillProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  hint?: string;
}

/** The flow's quiet way forward or back (GOO-787): VisitButton's neutral pill, with a disabled state. */
export function LetterPill({ label, onPress, disabled = false, hint }: LetterPillProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      style={[styles.pill, disabled && styles.pillDisabled]}
    >
      <Text style={[type.subheadline, styles.text, disabled && styles.textDisabled]}>{label}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    pill: {
      minHeight: HitTarget,
      justifyContent: 'center',
      alignSelf: 'flex-start',
      marginTop: Spacing.xl,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    pillDisabled: { backgroundColor: colors.hairline },
    // A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
    text: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textPrimary },
    textDisabled: { color: colors.textMuted },
  });
