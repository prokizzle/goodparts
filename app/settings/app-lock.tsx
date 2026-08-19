import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, Switch, Alert, StyleSheet, Platform } from 'react-native';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { useTheme } from '../../src/theme/ThemeContext';
import { getAppLock, setAppLockEnabled } from '../../src/services/appLockPreferences';
import {
  enableAppLockWithBiometrics,
  APP_LOCK_UNAVAILABLE_MESSAGE,
  appLockSubtitle,
} from '../../src/services/biometricAppLock';
import { hitSlopToReach } from '../../src/design-tokens/spacing';

// The native switch renders at ~51x31. hitSlop lifts the touch height on iOS,
// but on Android it is a NO-OP for a native Switch (RN 0.86 TouchTargetHelper
// only reads hitSlop from views implementing ReactHitSlopView, i.e.
// ReactViewGroup) — so the whole row is also pressable below.
const SWITCH_SLOP = hitSlopToReach(51, 31);

export default function AppLockScreen() {
  const { colors, type } = useTheme();
  const [enabled, setEnabled] = useState(false);
  // Two touch paths reach handleToggle (the Switch AND the row, for the
  // Android hitSlop gap) — the guard keeps a second tap from starting a
  // concurrent biometric prompt while the first is still awaiting.
  const toggling = useRef(false);

  useEffect(() => {
    let active = true;
    getAppLock().then((prefs) => {
      if (active) setEnabled(prefs.enabled);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (next: boolean) => {
    if (toggling.current) return;
    toggling.current = true;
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
        }
        return;
      }
      setEnabled(true);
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
          // The Switch stays the single accessible control; the row is reach, not semantics.
          accessible={false}
        >
          <Text style={[type.body, { color: colors.textPrimary }]}>Require unlock</Text>
          <Switch
            value={enabled}
            onValueChange={handleToggle}
            // The row is accessible={false}, so the Switch must carry its own name.
            accessibilityLabel="Require unlock"
            hitSlop={SWITCH_SLOP}
            trackColor={{ false: colors.hairline, true: colors.primary }}
            // GOO-437: theme-invariant white — platform switch thumbs stay white
            // in dark mode (this mirrors UISwitch/Material behavior).
            thumbColor="#ffffff"
            ios_backgroundColor={colors.hairline}
          />
        </Pressable>
      </SettingsCard>

      <Text style={[type.caption, { color: colors.textMuted, paddingHorizontal: 4 }]}>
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
    paddingHorizontal: 16,
    paddingVertical: 16,
    minHeight: 56,
  },
});
