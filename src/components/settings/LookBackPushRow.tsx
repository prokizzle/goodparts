import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing, hitSlopToReach } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { InlineError } from '../primitives';
import { SettingsCard, SettingsGroupLabel } from './SettingsScreen';
import { getAccount } from '../../services/accountAuth';
import { loadPartMonthPush, setPartMonthPush } from '../../supabase/journal';
import {
  ensureNotificationAccess,
  readNotificationAccess,
  type NotificationAccess,
} from '../../services/notificationPermission';
import { syncPushTokenToServer } from '../../services/pushTokenSync';

const TOGGLE_SLOP = hitSlopToReach(52, 32);

export const LOOK_BACK_LABEL = 'Something new to look back on';
export const LOOK_BACK_CAPTION =
  'One notification the first time a part has a few months of entries to look back on. It never names the part.';
export const LOOK_BACK_SAVE_FAILED = 'Couldn’t save this setting. Please try again.';
export const LOOK_BACK_NO_PERMISSION =
  'Notifications are off for GoodParts on this phone, so it won’t arrive here. Turn them on in Settings.';

/**
 * The opt-in look-back push (GOO-603). An account setting, unlike reminders: the worker sends the
 * push, once per part, to every phone signed in to the account. Off until the person turns it on.
 * Hidden when there is no account to set it for. Turning it on also asks for notification
 * permission on this phone if it still can, and registers the phone's token once granted; the
 * preference is saved either way, since it reaches the account's other phones too.
 */
export function LookBackPushRow() {
  const { colors, type } = useTheme();
  const [uid, setUid] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  // False until the stored value is read: a tap before then would be built on the default.
  const [hydrated, setHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the newest change may roll back or report: an older save settling late must not overwrite
  // a newer choice.
  const latest = useRef(0);
  // The value the server last confirmed: what a failed save rolls back to.
  const saved = useRef(false);
  // Saves run one after another, so an older `true` cannot land after a newer `false`.
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  // This phone's notification permission, null until read.
  const [access, setAccess] = useState<NotificationAccess | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const account = await getAccount();
        if (!live || !account.uid) return;
        setUid(account.uid);
        const stored = await loadPartMonthPush(account.uid);
        if (!live) return;
        saved.current = stored;
        setEnabled(stored);
        setHydrated(true);
      } catch {
        // Unreadable: the row stays held rather than showing a value it does not know.
      }
    })();
    readNotificationAccess()
      .then((next) => {
        if (live) setAccess(next);
      })
      // Unknown permission shows no note; turning the switch on asks again.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!uid) return null;

  const allowOnThisPhone = async () => {
    try {
      const granted = await ensureNotificationAccess();
      setAccess(granted ? 'granted' : await readNotificationAccess());
      if (granted) await syncPushTokenToServer();
    } catch {
      // The preference is saved regardless; this phone just may not receive it yet.
    }
  };

  const toggle = async () => {
    const next = !enabled;
    const request = ++latest.current;
    setEnabled(next);
    setError(null);
    if (next) void allowOnThisPhone();
    // The stored link swallows its rejection so one failed save can't wedge later ones.
    const run = saveChain.current.then(() => setPartMonthPush(next, uid));
    saveChain.current = run.catch(() => {});
    try {
      saved.current = await run;
      if (request === latest.current) setEnabled(saved.current);
    } catch {
      if (request !== latest.current) return;
      setEnabled(saved.current);
      setError(LOOK_BACK_SAVE_FAILED);
    }
  };

  return (
    <>
      <SettingsGroupLabel>Look back</SettingsGroupLabel>
      <SettingsCard>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={[type.body, { color: colors.textPrimary }]}>{LOOK_BACK_LABEL}</Text>
            <Text style={[type.caption, styles.rowCaption, { color: colors.textSecondary }]}>
              {LOOK_BACK_CAPTION}
            </Text>
          </View>
          <Pressable
            onPress={() => void toggle()}
            disabled={!hydrated}
            accessibilityRole="switch"
            accessibilityLabel={LOOK_BACK_LABEL}
            accessibilityState={{ checked: enabled }}
            hitSlop={TOGGLE_SLOP}
            style={({ pressed }) => [
              styles.toggleTrack,
              { backgroundColor: enabled ? colors.primary : colors.switchTrackOff },
              pressed && { opacity: ActiveOpacity },
            ]}
          >
            <View
              style={[
                styles.toggleKnob,
                { backgroundColor: colors.switchThumb, alignSelf: enabled ? 'flex-end' : 'flex-start' },
              ]}
            />
          </Pressable>
        </View>
      </SettingsCard>
      {enabled && access !== null && access !== 'granted' ? (
        <Text style={[type.caption, styles.note, { color: colors.textSecondary }]}>{LOOK_BACK_NO_PERMISSION}</Text>
      ) : null}
      {error ? <InlineError message={error} style={styles.error} /> : null}
    </>
  );
}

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
  note: { marginBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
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
});
