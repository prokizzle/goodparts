import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, View, Text, Pressable, StyleSheet } from 'react-native';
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
import {
  ensureNotificationAccess,
  readNotificationAccess,
  reminderPermissionRow,
  type NotificationAccess,
  type ReminderPermissionRow,
} from '../../src/services/notificationPermission';
import { Spacing, hitSlopToReach } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { InlineError } from '../../src/components/primitives';
import { LookBackPushRow } from '../../src/components/settings/LookBackPushRow';

const DAY_SLOP = hitSlopToReach(40, 40);
const STEP_SLOP = hitSlopToReach(40, 40);
const TOGGLE_SLOP = hitSlopToReach(52, 32);

const SAVE_FAILED = 'Couldn’t save your reminder settings. Please try again.';
const SCHEDULE_FAILED = 'Saved, but reminders couldn’t be scheduled. Check notification permissions.';
const PERMISSION_CHECK_FAILED = 'Couldn’t check notification permission. Please try again.';
const OPEN_SETTINGS_FAILED = 'Couldn’t open Settings. Open it from your home screen instead.';

export default function RemindersScreen() {
  const { colors, type } = useTheme();
  const [prefs, setPrefs] = useState<ReminderPrefs>(DEFAULT_REMINDERS);
  const [error, setError] = useState<string | null>(null);
  // False until the stored-reminders read settles. Before that `prefs` is DEFAULT_REMINDERS, so a
  // change would be built from the defaults and replace the stored time and days, and the read
  // would then land over it and put the older value back on screen while storage held the change.
  // The toggle is disabled until then; it is the only control rendered before the read, because
  // the time and day controls appear only once reminders are enabled.
  const [hydrated, setHydrated] = useState(false);
  // The last value the store confirmed — what a failed save rolls back to. The read sets it before
  // any commit can start.
  const saved = useRef<ReminderPrefs>(DEFAULT_REMINDERS);
  // Only the newest commit may roll back or report: an older save settling late
  // must not overwrite a newer choice.
  const latestCommit = useRef(0);
  // Every apply runs after the previous one settles. applyReminders persists, cancels and
  // reschedules; two overlapping calls could interleave those steps and let an older choice
  // finish last, leaving notifications armed for it while the UI shows the newer one.
  const applyChain = useRef<Promise<unknown>>(Promise.resolve());
  // The notification permission, null until the first read settles (GOO-532). Scheduling never
  // checked it: on Android 13+ it succeeds with notifications denied, so the switch turned on and
  // nothing ever fired, and on iOS someone who skipped onboarding was never asked.
  const [access, setAccess] = useState<NotificationAccess | null>(null);

  useEffect(() => {
    let active = true;
    getReminders()
      .then((loaded) => {
        if (!active) return;
        saved.current = loaded;
        setPrefs(loaded);
      })
      .catch(() => {
        if (active) setError('Couldn’t load your reminder settings.');
      })
      .finally(() => {
        // A failed read has settled too: the controls come back on the defaults, with the error
        // showing, rather than leaving the screen with nothing the user can change.
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Single funnel for every change: persist, (re)schedule, and update local state.
  const commit = async (next: ReminderPrefs) => {
    // Backstop only, which no test reaches: the disabled toggle is what holds changes back before
    // the read. It keeps a control added later, and rendered before the read, from writing defaults.
    if (!hydrated) return;
    const seq = ++latestCommit.current;
    setPrefs(next);
    setError(null);
    // The stored link swallows its rejection so one failed apply can't wedge later ones;
    // this commit still awaits (and handles) its own run.
    const run = applyChain.current.then(() => applyReminders(next));
    applyChain.current = run.catch(() => {});
    try {
      const scheduled = await run;
      saved.current = next;
      if (seq === latestCommit.current && !scheduled) setError(SCHEDULE_FAILED);
    } catch {
      if (seq !== latestCommit.current) return;
      setPrefs(saved.current);
      setError(SAVE_FAILED);
    }
  };

  // The AppState listener lives for the whole mount, so it reaches the current prefs and commit
  // through refs rather than the ones it closed over (whose `hydrated` is still false).
  const prefsRef = useRef(prefs);
  const commitRef = useRef(commit);
  useEffect(() => {
    prefsRef.current = prefs;
    commitRef.current = commit;
  });

  // Read on open, and again on every return to the foreground: the user may have just changed it
  // in Settings. A grant that arrives while reminders are on re-applies them now, rather than at
  // the next boot's restoreScheduledReminders.
  useEffect(() => {
    let active = true;
    let current: NotificationAccess | null = null;
    const refresh = () => {
      readNotificationAccess()
        .then((next) => {
          if (!active) return;
          const newlyGranted = next === 'granted' && current !== null && current !== 'granted';
          current = next;
          setAccess(next);
          if (newlyGranted && prefsRef.current.enabled) void commitRef.current(prefsRef.current);
        })
        // A failed read leaves the last known state: the switch still asks before arming.
        .catch(() => {});
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  /** Asks for the permission if the OS still can. Resolves whether reminders may be armed. */
  const requestAccess = async (): Promise<boolean> => {
    try {
      const allowed = await ensureNotificationAccess();
      setAccess(allowed ? 'granted' : 'blocked');
      return allowed;
    } catch {
      setError(PERMISSION_CHECK_FAILED);
      return false;
    }
  };

  const toggleEnabled = async () => {
    const enabled = !prefs.enabled;
    // Don't enable a reminder with no days selected — it would schedule nothing.
    const weekdays = enabled && prefs.weekdays === 0 ? WEEKDAYS_MASK : prefs.weekdays;
    // Only a grant arms reminders, as in onboarding; turning them off never asks.
    if (enabled && !(await requestAccess())) return;
    void commit({ ...prefs, enabled, weekdays });
  };

  const handlePermissionAction = async (action: ReminderPermissionRow['action']) => {
    if (action === 'openSettings') {
      await Linking.openSettings().catch(() => setError(OPEN_SETTINGS_FAILED));
      return;
    }
    if (await requestAccess()) void commit(prefsRef.current);
  };

  const permissionRow = reminderPermissionRow(access, prefs.enabled);

  const stepHour = (delta: number) => {
    const hour = (prefs.hour + delta + 24) % 24;
    void commit({ ...prefs, hour });
  };

  const stepMinute = (delta: number) => {
    // Steps of 5, wrapping 0..55.
    const minute = (prefs.minute + delta * 5 + 60) % 60;
    void commit({ ...prefs, minute });
  };

  const toggleWeekday = (index: number) => {
    const weekdays = prefs.weekdays ^ (1 << index);
    // Clearing the last day turns the reminder off rather than leaving it "on"
    // with nothing scheduled.
    const enabled = weekdays === 0 ? false : prefs.enabled;
    void commit({ ...prefs, weekdays, enabled });
  };

  // GOO-585: the next reminder shows home's question and takes a typed answer. Off by default.
  const toggleQuestion = () => void commit({ ...prefs, showQuestion: !prefs.showQuestion });

  const selectedDays = weekdayList(prefs.weekdays);
  const isDaySelected = (i: number) => selectedDays.includes(i);

  return (
    <SettingsScreen title="Reminders" subtitle="Gentle nudges to check in">
      <SettingsCard>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={[type.body, { color: colors.textPrimary }]}>Enable reminders</Text>
            <Text style={[type.caption, styles.rowCaption, { color: colors.textSecondary }]}>
              A soft prompt to pause and listen inward
            </Text>
          </View>
          <Pressable
            onPress={() => void toggleEnabled()}
            // Pressable adds `disabled` to accessibilityState, so the pending state is announced.
            disabled={!hydrated}
            accessibilityRole="switch"
            accessibilityLabel="Enable reminders"
            accessibilityState={{ checked: prefs.enabled }}
            hitSlop={TOGGLE_SLOP}
            style={({ pressed }) => [
              styles.toggleTrack,
              { backgroundColor: prefs.enabled ? colors.primary : colors.switchTrackOff },
              pressed && { opacity: ActiveOpacity },
            ]}
          >
            <View
              style={[
                styles.toggleKnob,
                {
                  backgroundColor: colors.switchThumb,
                  alignSelf: prefs.enabled ? 'flex-end' : 'flex-start',
                },
              ]}
            />
          </Pressable>
        </View>
      </SettingsCard>
      {error ? <InlineError message={error} style={styles.error} /> : null}
      {permissionRow ? (
        <SettingsCard>
          <View style={styles.row}>
            <Text style={[type.caption, styles.rowText, { color: colors.textSecondary }]}>
              {permissionRow.message}
            </Text>
            <Pressable
              onPress={() => void handlePermissionAction(permissionRow.action)}
              accessibilityRole="button"
              accessibilityLabel={permissionRow.actionLabel}
              hitSlop={STEP_SLOP}
              style={({ pressed }) => pressed && { opacity: ActiveOpacity }}
            >
              <Text style={[type.captionBold, { color: colors.primary }]}>{permissionRow.actionLabel}</Text>
            </Pressable>
          </View>
        </SettingsCard>
      ) : null}

      {prefs.enabled ? (
        <>
          <SettingsGroupLabel>Time</SettingsGroupLabel>
          <SettingsCard>
            <View style={styles.timeHeader}>
              <Text style={[type.title2, styles.tabular, { color: colors.textPrimary }]}>
                {formatTime(prefs.hour, prefs.minute)}
              </Text>
            </View>

            <View style={styles.stepperRow}>
              <View style={styles.stepperGroup}>
                <Text style={[type.caption, styles.stepLabel, { color: colors.textSecondary }]}>
                  Hour
                </Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    onPress={() => stepHour(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease hour"
                    hitSlop={STEP_SLOP}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <GoodPartsIcon name="remove" size={20} color={colors.textPrimary} />
                  </Pressable>
                  <Text style={[type.body, styles.stepValue, styles.tabular, { color: colors.textPrimary }]}>
                    {String(prefs.hour).padStart(2, '0')}
                  </Text>
                  <Pressable
                    onPress={() => stepHour(1)}
                    accessibilityRole="button"
                    accessibilityLabel="Increase hour"
                    hitSlop={STEP_SLOP}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <GoodPartsIcon name="add" size={20} color={colors.textPrimary} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.stepperGroup}>
                <Text style={[type.caption, styles.stepLabel, { color: colors.textSecondary }]}>
                  Minute
                </Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    onPress={() => stepMinute(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease minute"
                    hitSlop={STEP_SLOP}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <GoodPartsIcon name="remove" size={20} color={colors.textPrimary} />
                  </Pressable>
                  <Text style={[type.body, styles.stepValue, styles.tabular, { color: colors.textPrimary }]}>
                    {String(prefs.minute).padStart(2, '0')}
                  </Text>
                  <Pressable
                    onPress={() => stepMinute(1)}
                    accessibilityRole="button"
                    accessibilityLabel="Increase minute"
                    hitSlop={STEP_SLOP}
                    style={({ pressed }) => [styles.stepBtn, { backgroundColor: colors.surface }, pressed && { opacity: ActiveOpacity }]}
                  >
                    <GoodPartsIcon name="add" size={20} color={colors.textPrimary} />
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

          <SettingsGroupLabel>Question</SettingsGroupLabel>
          <SettingsCard>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={[type.body, { color: colors.textPrimary }]}>Show the question in reminders</Text>
                <Text style={[type.caption, styles.rowCaption, { color: colors.textSecondary }]}>
                  {QUESTION_CAPTION}
                </Text>
              </View>
              <Pressable
                onPress={toggleQuestion}
                disabled={!hydrated}
                accessibilityRole="switch"
                accessibilityLabel="Show the question in reminders"
                accessibilityState={{ checked: prefs.showQuestion === true }}
                hitSlop={TOGGLE_SLOP}
                style={({ pressed }) => [
                  styles.toggleTrack,
                  { backgroundColor: prefs.showQuestion ? colors.primary : colors.switchTrackOff },
                  pressed && { opacity: ActiveOpacity },
                ]}
              >
                <View
                  style={[
                    styles.toggleKnob,
                    { backgroundColor: colors.switchThumb, alignSelf: prefs.showQuestion ? 'flex-end' : 'flex-start' },
                  ]}
                />
              </Pressable>
            </View>
          </SettingsCard>
        </>
      ) : null}
      {/* GOO-603: an account setting, shown whether or not reminders are on. */}
      <LookBackPushRow />
    </SettingsScreen>
  );
}

/** GOO-585's opt-in, in words: what it shows, where, and who can read it. */
const QUESTION_CAPTION =
  'Your next reminder shows a question from your journal, and you can type your answer there. Anyone who can see your phone’s screen can read it. It stays hidden while App lock is on.';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.lg,
  },
  rowText: {
    flex: 1,
    paddingRight: Spacing.md,
  },
  rowCaption: { marginTop: Spacing.xs },
  error: { marginBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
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
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.sm,
  },
  tabular: { fontVariant: ['tabular-nums'] },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xxl,
  },
  stepperGroup: {
    alignItems: 'center',
  },
  stepLabel: { marginBottom: Spacing.sm },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    minWidth: 36,
    textAlign: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xl,
  },
  dayCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
