import { StyleSheet, Text, View } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

interface JournalGreetingProps {
  todayLabel: string;
  lastEntryLabel?: string;
}

/** GOO-448 / decision 018: the flame streak counter is deliberately gone —
 *  a chain mechanic pressures the user to journal, which is the manager-part
 *  bait GOO-377 rejected for a Self score. Orientation stays: when the last
 *  entry was, with no count to protect. */
function orientationText(lastEntryLabel?: string): string {
  if (!lastEntryLabel) return 'No entries yet';
  return lastEntryLabel.charAt(0).toUpperCase() + lastEntryLabel.slice(1);
}

export function JournalGreeting({ todayLabel, lastEntryLabel }: JournalGreetingProps) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.greeting}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{todayLabel}</Text>
      {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
          (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
      <Text style={[type.display, styles.greetingTitle]}>
        Hello, friend<Text style={{ color: colors.accent }}>.</Text>
      </Text>
      <Text style={[type.subheadline, styles.orientation, { color: colors.textSecondary }]}>
        {orientationText(lastEntryLabel)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  greeting: {
    paddingHorizontal: Spacing.xxl,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  greetingTitle: {
    // GOO-443 class: fontSize override owns its lineHeight (the scaled display
    // box is smaller than 36 at the small text step).
    fontSize: 36,
    lineHeight: 40,
    marginTop: Spacing.sm,
  },
  orientation: { marginTop: Spacing.sm },
});
