import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';

interface JobDonePanelProps {
  onView: () => void;
}

export function JobDonePanel({ onView }: JobDonePanelProps) {
  const { colors, type } = useTheme();
  return (
    <View
      style={[
        styles.doneCard,
        // Success tints from the theme: 0x17 ≈ 9%, 0x33 = 20% (the old rgba alphas).
        { backgroundColor: `${colors.success}17`, borderColor: `${colors.success}33` },
      ]}
    >
      <Text style={[type.footnote, styles.doneText, { color: colors.textPrimary }]}>
        Everything settled. Your entry is ready, with what came up gathered alongside it.
      </Text>
      <TouchableOpacity
        onPress={onView}
        style={[styles.viewEntryBtn, { backgroundColor: colors.accent }]}
        activeOpacity={0.85}
        accessibilityRole="button"
      >
        <Text style={[styles.viewEntryText, { color: colors.textOnPrimary }]}>View the entry</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  doneCard: {
    marginTop: Spacing.md,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
  },
  doneText: { lineHeight: 20 },
  // No coloured glow: the accent fill carries the emphasis on its own.
  viewEntryBtn: {
    marginTop: Spacing.md,
    minHeight: HitTarget,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Ink comes from the theme at render — '#fff' on the dark palette's light-sage
  // accent was 2.17:1 (GOO-437's Layer B, literal-coded so the token sweep missed it).
  viewEntryText: { fontFamily: FontFamilies.sansBold, fontWeight: '600', fontSize: 14.5 },
});
