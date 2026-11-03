import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { formatTime } from '../../services/reminderPreferences';
import { HitTarget } from '../../design-tokens/spacing';
import { REMINDER_TIME_LABEL, type ReminderTimePickerProps } from './reminderTime';

/**
 * Fallback for a platform with no native picker (the app ships on iOS and Android, which have
 * their own files beside this one). It shows the time and changes nothing.
 */
export function ReminderTimePicker({ hour, minute }: ReminderTimePickerProps) {
  const { colors, type } = useTheme();
  const shown = formatTime(hour, minute);
  return (
    <View
      accessible
      accessibilityLabel={REMINDER_TIME_LABEL}
      accessibilityValue={{ text: shown }}
      style={styles.row}
    >
      <Text style={[type.body, { color: colors.textPrimary }]}>Time</Text>
      <Text style={[type.body, { color: colors.textSecondary }]}>{shown}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: HitTarget },
});
