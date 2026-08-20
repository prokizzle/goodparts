import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';

interface JobDonePanelProps {
  onView: () => void;
}

export function JobDonePanel({ onView }: JobDonePanelProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.doneCard}>
      <Text style={[styles.doneText, { color: colors.textPrimary }]}>
        Everything settled. Your entry is ready, with what came up gathered alongside it.
      </Text>
      <TouchableOpacity
        onPress={onView}
        style={[styles.viewEntryBtn, { backgroundColor: colors.accent, shadowColor: colors.accent }]}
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
    marginTop: 12,
    borderRadius: Radius.xl,
    padding: 16,
    backgroundColor: 'rgba(92,138,84,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(92,138,84,0.20)',
  },
  doneText: { fontSize: 13.5, lineHeight: 20 },
  viewEntryBtn: {
    marginTop: 13,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  // Ink comes from the theme at render — '#fff' on the dark palette's light-sage
  // accent was 2.17:1 (GOO-437's Layer B, literal-coded so the token sweep missed it).
  viewEntryText: { fontFamily: FontFamilies.sansBold, fontWeight: '600', fontSize: 14.5 },
});
