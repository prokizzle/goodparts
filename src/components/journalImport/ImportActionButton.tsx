import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';

interface ImportActionButtonProps {
  label: string;
  onPress: () => void;
  /** The one filled action on a step; everything else is the neutral pill. */
  tone?: 'primary' | 'quiet';
  disabled?: boolean;
  busy?: boolean;
  hint?: string;
  /** The spoken name when the visible label alone is ambiguous (several cards' Keep). */
  accessibilityLabel?: string;
}

/** The import screen's buttons: a filled primary for the step's action, a hairline pill otherwise. */
export function ImportActionButton({
  label,
  onPress,
  tone = 'quiet',
  disabled = false,
  busy = false,
  hint,
  accessibilityLabel,
}: ImportActionButtonProps) {
  const { colors, type } = useTheme();
  const primary = tone === 'primary';
  const inactive = disabled || busy;
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={inactive ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: inactive, busy }}
      style={[
        styles.button,
        primary
          ? { backgroundColor: colors.primary, borderColor: colors.primary }
          : { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
        inactive && styles.inactive,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={primary ? colors.textOnPrimary : colors.textSecondary} /> : null}
      <Text style={[type.subheadline, styles.label, { color: primary ? colors.textOnPrimary : colors.textPrimary }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    minHeight: HitTarget,
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  // A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
  label: { fontFamily: FontFamilies.sansBold, fontWeight: '600' },
  inactive: { opacity: 0.5 },
});
