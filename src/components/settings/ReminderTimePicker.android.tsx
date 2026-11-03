import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Host, TimePickerDialog } from '@expo/ui/jetpack-compose';
import { useTheme } from '../../theme/ThemeContext';
import { formatTime } from '../../services/reminderPreferences';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import {
  REMINDER_TIME_LABEL,
  reminderTimeDate,
  reminderTimeOf,
  uses24HourClock,
  type ReminderTimePickerProps,
} from './reminderTime';

/**
 * The reminder time as a row that opens Material 3's time dialog (goodparts-3vp, HIG-03): one tap
 * to open, any hour and minute, then Save. Dismissing it leaves the time as it was.
 */
export function ReminderTimePicker({ hour, minute, onChange }: ReminderTimePickerProps) {
  const { colors, type } = useTheme();
  const [open, setOpen] = useState(false);
  const shown = formatTime(hour, minute);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={REMINDER_TIME_LABEL}
        accessibilityValue={{ text: shown }}
        style={({ pressed }) => [styles.row, pressed && { opacity: ActiveOpacity }]}
      >
        <Text style={[type.body, { color: colors.textPrimary }]}>Time</Text>
        <Text style={[type.body, styles.value, { color: colors.primary }]}>{shown}</Text>
      </Pressable>
      {open ? (
        <Host matchContents>
          <TimePickerDialog
            initialDate={reminderTimeDate(hour, minute).toISOString()}
            is24Hour={uses24HourClock()}
            confirmButtonLabel="Save"
            dismissButtonLabel="Cancel"
            color={colors.primary}
            onDateSelected={(date) => {
              setOpen(false);
              onChange(reminderTimeOf(date));
            }}
            onDismissRequest={() => setOpen(false)}
          />
        </Host>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: HitTarget,
  },
  value: { fontVariant: ['tabular-nums'] },
});
