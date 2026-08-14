import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import {
  SettingsScreen,
  SettingsCard,
  SettingsGroupLabel,
} from '../../src/components/settings/SettingsScreen';
import { useTheme } from '../../src/theme/ThemeContext';
import {
  getReminders,
  formatTime,
  WEEKDAY_LABELS,
  WEEKDAYS_MASK,
  DEFAULT_REMINDERS,
  weekdayList,
  type ReminderPrefs,
} from '../../src/services/reminderPreferences';
import { applyReminders } from '../../src/services/reminderActivation';
import { hitSlopToReach } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';

const TOGGLE_OFF = 'rgba(120,120,128,0.18)';

const DAY_SLOP = hitSlopToReach(40, 40);

export default function RemindersScreen() {
  const { colors, type } = useTheme();
  const [prefs, setPrefs] = useState<ReminderPrefs>(DEFAULT_REMINDERS);

  useEffect(() => {
    let active = true;
    getReminders()
      .then((loaded) => {
        if (active) setPrefs(loaded);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Single funnel for every change: persist, (re)schedule, and update local state.
  const commit = (next: ReminderPrefs) => {
    setPrefs(next);
    applyReminders(next).catch(() => {});
  };

  const toggleEnabled = () => {
    const enabled = !prefs.enabled;
    // Don't enable a reminder with no days selected — it would schedule nothing.
    const weekdays = enabled && prefs.weekdays === 0 ? WEEKDAYS_MASK : prefs.weekdays;
    commit({ ...prefs, enabled, weekdays });
  };

  const stepHour = (delta: number) => {
    const hour = (prefs.hour + delta + 24) % 24;
    commit({ ...prefs, hour });
  };

  const stepMinute = (delta: number) => {
    // Steps of 5, wrapping 0..55.
    const minute = (prefs.minute + delta * 5 + 60) % 60;
    commit({ ...prefs, minute });
  };

  const toggleWeekday = (index: number) => {
    const weekdays = prefs.weekdays ^ (1 << index);
    // Clearing the last day turns the reminder off rather than leaving it "on"
    // with nothing scheduled.
    const enabled = weekdays === 0 ? false : prefs.enabled;
    commit({ ...prefs, weekdays, enabled });
  };

  const selectedDays = weekdayList(prefs.weekdays);
  const isDaySelected = (i: number) => selectedDays.includes(i);

  return (
    <SettingsScreen title="Reminders" subtitle="Gentle nudges to check in">
      <SettingsCard>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={[type.body, { color: colors.textPrimary }]}>Enable reminders</Text>
            <Text style={[type.caption, { color: colors.textSecondary, marginTop: 2 }]}>
              A soft prompt to pause and listen inward
            </Text>
          </View>
          <Pressable
            onPress={toggleEnabled}
            accessibilityRole="switch"
            accessibilityState={{ checked: prefs.enabled }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={({ pressed }) => [
              styles.toggleTrack,
              { backgroundColor: prefs.enabled ? colors.primary : TOGGLE_OFF },
              pressed && { opacity: ActiveOpacity },
            ]}
          >
            <View
              style={[
                styles.toggleKnob,
                {
                  // GOO-437: theme-invariant white — this custom toggle mimics
                  // the platform switch, whose thumb stays white in dark mode
                  // (matches app-lock's native Switch thumbColor).
                  backgroundColor: '#ffffff',
                  alignSelf: prefs.enabled ? 'flex-end' : 'flex-start',
                },
              ]}
            />
          </Pressable>
        </View>
      </SettingsCard>

      {prefs.enabled ? (
        <>
          <SettingsGroupLabel>Time</SettingsGroupLabel>
          <SettingsCard>
            <View style={styles.timeHeader}>
              <Text style={[type.title2, { color: colors.textPrimary }]}>
                {formatTime(prefs.hour, prefs.minute)}
              </Text>
            </View>

            <View style={styles.stepperRow}>
              <View style={styles.stepperGroup}>
                <Text style={[type.caption, { color: colors.textSecondary, marginBottom: 8 }]}>
                  Hour
                </Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    onPress={() => stepHour(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease hour"
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <Text style={[styles.stepGlyph, { color: colors.textPrimary }]}>−</Text>
                  </Pressable>
                  <Text style={[type.body, styles.stepValue, { color: colors.textPrimary }]}>
                    {String(prefs.hour).padStart(2, '0')}
                  </Text>
                  <Pressable
                    onPress={() => stepHour(1)}
                    accessibilityRole="button"
                    accessibilityLabel="Increase hour"
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <Text style={[styles.stepGlyph, { color: colors.textPrimary }]}>+</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.stepperGroup}>
                <Text style={[type.caption, { color: colors.textSecondary, marginBottom: 8 }]}>
                  Minute
                </Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    onPress={() => stepMinute(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease minute"
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <Text style={[styles.stepGlyph, { color: colors.textPrimary }]}>−</Text>
                  </Pressable>
                  <Text style={[type.body, styles.stepValue, { color: colors.textPrimary }]}>
                    {String(prefs.minute).padStart(2, '0')}
                  </Text>
                  <Pressable
                    onPress={() => stepMinute(1)}
                    accessibilityRole="button"
                    accessibilityLabel="Increase minute"
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <Text style={[styles.stepGlyph, { color: colors.textPrimary }]}>+</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </SettingsCard>

          <SettingsGroupLabel>On these days</SettingsGroupLabel>
          <SettingsCard>
            <View style={styles.weekdayRow}>
              {WEEKDAY_LABELS.map((label, i) => {
                const selected = isDaySelected(i);
                return (
                  <Pressable
                    key={label}
                    onPress={() => toggleWeekday(i)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={label}
                    hitSlop={DAY_SLOP}
                    style={({ pressed }) => [
                      styles.dayCircle,
                      { backgroundColor: selected ? colors.primary : colors.surface },
                      pressed && { opacity: ActiveOpacity },
                    ]}
                  >
                    <Text
                      style={[
                        type.captionBold,
                        { color: selected ? colors.textOnPrimary : colors.textSecondary },
                      ]}
                    >
                      {label[0]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </SettingsCard>
        </>
      ) : null}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  rowText: {
    flex: 1,
    paddingRight: 12,
  },
  toggleTrack: {
    width: 52,
    height: 32,
    borderRadius: 16,
    padding: 3,
    justifyContent: 'center',
  },
  toggleKnob: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  timeHeader: {
    alignItems: 'center',
    paddingTop: 20,
    paddingBottom: 8,
  },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 22,
  },
  stepperGroup: {
    alignItems: 'center',
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '500',
  },
  stepValue: {
    minWidth: 36,
    textAlign: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 18,
  },
  dayCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
