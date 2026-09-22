import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, Text, StyleSheet } from 'react-native';
import { SettingsCard, SettingsScreen } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { useTheme } from '../../src/theme/ThemeContext';
import {
  loadEyesClosedRecordingPreference,
  setEyesClosedRecordingEnabled,
} from '../../src/services/eyesClosedPreferences';
import { HitTarget, Spacing, hitSlopToReach } from '../../src/design-tokens/spacing';

const SWITCH_SLOP = hitSlopToReach(51, 31);

export default function EyesClosedSettingsScreen() {
  const { colors, type } = useTheme();
  const [enabled, setEnabled] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggling = useRef(false);

  useEffect(() => {
    let active = true;
    loadEyesClosedRecordingPreference()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {
        if (active) setError('Couldn’t load your Eyes-closed setting.');
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggle = async (next: boolean) => {
    if (!hydrated || toggling.current) return;
    toggling.current = true;
    setError(null);
    try {
      await setEyesClosedRecordingEnabled(next);
      setEnabled(next);
    } catch {
      setError('Couldn’t save your Eyes-closed setting. Please try again.');
    } finally {
      toggling.current = false;
    }
  };

  return (
    <SettingsScreen title="Eyes-closed recording" subtitle="Record without watching the screen">
      <SettingsCard>
        <Pressable
          style={styles.row}
          onPress={() => void toggle(!enabled)}
          disabled={!hydrated}
          accessible={false}
        >
          <Text style={[type.body, { color: colors.textPrimary }]}>Use Eyes-closed mode</Text>
          <Switch
            value={enabled}
            onValueChange={toggle}
            disabled={!hydrated}
            accessibilityLabel="Use Eyes-closed mode"
            hitSlop={SWITCH_SLOP}
            trackColor={{ false: colors.switchTrackOff, true: colors.primary }}
            thumbColor={colors.switchThumb}
            ios_backgroundColor={colors.switchTrackOff}
          />
        </Pressable>
      </SettingsCard>
      {error ? <InlineError message={error} style={styles.error} /> : null}
      <Text style={[type.caption, styles.note, { color: colors.textMuted }]}>When enabled, start and stop with haptics and a minimal recording surface. GoodParts records the whole take after you stop; it never auto-submits on silence.</Text>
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
