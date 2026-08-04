import React, { useEffect, useState } from 'react';
import { View, Text, Switch, Alert, StyleSheet } from 'react-native';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { useTheme } from '../../src/theme/ThemeContext';
import { Typography } from '../../src/design-tokens/typography';
import { getAppLock, setAppLockEnabled } from '../../src/services/appLockPreferences';
import {
  enableAppLockWithBiometrics,
  APP_LOCK_UNAVAILABLE_MESSAGE,
} from '../../src/services/biometricAppLock';

export default function AppLockScreen() {
  const { colors } = useTheme();
  const [enabled, setEnabled] = useState(false);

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
  };

  return (
    <SettingsScreen title="App lock" subtitle="Require Face ID / passcode">
      <SettingsCard>
        <View style={styles.row}>
          <Text style={[Typography.body, { color: colors.textPrimary }]}>Require unlock</Text>
          <Switch
            value={enabled}
            onValueChange={handleToggle}
            trackColor={{ false: colors.hairline, true: colors.primary }}
            thumbColor={colors.white}
            ios_backgroundColor={colors.hairline}
          />
        </View>
      </SettingsCard>

      <Text style={[Typography.caption, { color: colors.textMuted, paddingHorizontal: 4 }]}>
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
