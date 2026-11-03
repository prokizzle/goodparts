import { StyleSheet } from 'react-native';
import { DatePicker, Host } from '@expo/ui/swift-ui';
import { accessibilityLabel, datePickerStyle, tint } from '@expo/ui/swift-ui/modifiers';
import { useTheme } from '../../theme/ThemeContext';
import { REMINDER_TIME_LABEL, reminderTimeDate, reminderTimeOf, type ReminderTimePickerProps } from './reminderTime';

/**
 * The reminder time as SwiftUI's compact DatePicker (goodparts-3vp, HIG-03): one tap opens the
 * system wheel, which follows the device's 12/24-hour setting and any minute, not steps of five.
 * The title is the row's visible label, as in Settings.
 */
export function ReminderTimePicker({ hour, minute, onChange }: ReminderTimePickerProps) {
  const { colors, resolved } = useTheme();
  return (
    <Host style={styles.host} matchContents={{ vertical: true }} colorScheme={resolved}>
      <DatePicker
        title="Time"
        selection={reminderTimeDate(hour, minute)}
        displayedComponents={['hourAndMinute']}
        onDateChange={(date) => onChange(reminderTimeOf(date))}
        modifiers={[datePickerStyle('compact'), tint(colors.primary), accessibilityLabel(REMINDER_TIME_LABEL)]}
      />
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { width: '100%' },
});
