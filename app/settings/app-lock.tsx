import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, Switch, Alert, StyleSheet, Platform } from 'react-native';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { useTheme } from '../../src/theme/ThemeContext';
import { getAppLock, setAppLockEnabled } from '../../src/services/appLockPreferences';
import {
  enableAppLockWithBiometrics,
  APP_LOCK_UNAVAILABLE_MESSAGE,
  appLockSubtitle,
} from '../../src/services/biometricAppLock';
import { HitTarget, Spacing, hitSlopToReach } from '../../src/design-tokens/spacing';

// The native switch renders at ~51x31. hitSlop lifts the touch height on iOS,
// but on Android it is a NO-OP for a native Switch (RN 0.86 TouchTargetHelper
// only reads hitSlop from views implementing ReactHitSlopView, i.e.
// ReactViewGroup) — so the whole row is also pressable below.
const SWITCH_SLOP = hitSlopToReach(51, 31);

const TOGGLE_FAILED = 'Couldn’t change app lock. Please try again.';

export default function AppLockScreen() {
  const { colors, type } = useTheme();
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // False until the stored-setting read settles. Until then `enabled` is the default rather than
  // what storage holds, so the row would toggle from a value the user never had, and nothing
  // stopped the read from landing after a change and putting its older value back on the switch.
  // Both controls wait for it, which also leaves the screen independent of storage ordering.
  const [hydrated, setHydrated] = useState(false);
  // Two touch paths reach handleToggle (the Switch AND the row, for the
  // Android hitSlop gap) — the guard keeps a second tap from starting a
  // concurrent biometric prompt while the first is still awaiting.
  const toggling = useRef(false);

  useEffect(() => {
    let active = true;
    getAppLock()
      .then((prefs) => {
        if (active) setEnabled(prefs.enabled);
      })
      .catch(() => {
        if (active) setError('Couldn’t read your app lock setting.');
      })
      .finally(() => {
        // A failed read has settled too. The toggle writes an explicit value either way, so the
        // screen stays usable with the error showing rather than locking the user out.
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (next: boolean) => {
    if (!hydrated || toggling.current) return;
    toggling.current = true;
    setError(null);
    try {
      if (!next) {
        await setAppLockEnabled(false);
        setEnabled(false);
        return;
      }

      const result = await enableAppLockWithBiometrics();
      if (!result.ok) {
        // A declined prompt needs no explanation — the user just dismissed it.
        if (result.reason === 'unavailable') {
          Alert.alert('Not available', APP_LOCK_UNAVAILABLE_MESSAGE);
        } else if (result.reason === 'error') {
          // The service reports native/storage failures as a result, not a throw.
          const stored = await getAppLock().catch(() => null);
          if (stored) setEnabled(stored.enabled);
          setError(TOGGLE_FAILED);
        }
        return;
      }
      setEnabled(true);
    } catch {
      // `enabled` only moves after a successful save, so the switch already shows
      // the stored value; say why it didn't change.
      setError(TOGGLE_FAILED);
    } finally {
      toggling.current = false;
    }
  };

  return (
    <SettingsScreen title="App lock" subtitle={appLockSubtitle(Platform.OS)}>
      <SettingsCard>
        <Pressable
          style={styles.row}
          onPress={() => void handleToggle(!enabled)}
          disabled={!hydrated}
          // The Switch stays the single accessible control; the row is reach, not semantics.
          accessible={false}
        >
          <Text style={[type.body, { color: colors.textPrimary }]}>Require unlock</Text>
          <Switch
            value={enabled}
            onValueChange={handleToggle}
            disabled={!hydrated}
            // The row is accessible={false}, so the Switch must carry its own name.
            accessibilityLabel="Require unlock"
            hitSlop={SWITCH_SLOP}
            // switchTrackOff, not hairline: the 8% hairline all but vanishes in dark mode.
            trackColor={{ false: colors.switchTrackOff, true: colors.primary }}
            // Platform switch thumbs stay white in dark mode (UISwitch/Material).
            thumbColor={colors.switchThumb}
            ios_backgroundColor={colors.switchTrackOff}
          />
        </Pressable>
      </SettingsCard>
      {error ? <InlineError message={error} style={styles.error} /> : null}

      <Text style={[type.caption, styles.note, { color: colors.textMuted }]}>
        GoodParts will lock when you leave the app and ask to unlock when you return. Takes effect
        next time you reopen the app.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.lg,
    minHeight: HitTarget,
  },
  error: { marginBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
  note: { paddingHorizontal: Spacing.xs },
});
