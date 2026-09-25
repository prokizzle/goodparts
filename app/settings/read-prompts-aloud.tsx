import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, Text, StyleSheet } from 'react-native';
import { SettingsCard, SettingsScreen } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { useTheme } from '../../src/theme/ThemeContext';
import {
  loadReadPromptsAloudPreference,
  setReadPromptsAloudEnabled,
} from '../../src/services/readPromptsAloudPreference';
import { HitTarget, Spacing, hitSlopToReach } from '../../src/design-tokens/spacing';

const SWITCH_SLOP = hitSlopToReach(51, 31);

/** The opt-in for GOO-739's Listen control on a prompt; laid out like the Eyes-closed setting. */
export default function ReadPromptsAloudSettingsScreen() {
  const { colors, type } = useTheme();
  const [enabled, setEnabled] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggling = useRef(false);

  useEffect(() => {
    let active = true;
    loadReadPromptsAloudPreference()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {
        if (active) setError('Couldn’t load your Read prompts aloud setting.');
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
      await setReadPromptsAloudEnabled(next);
      setEnabled(next);
    } catch {
      setError('Couldn’t save your Read prompts aloud setting. Please try again.');
    } finally {
      toggling.current = false;
    }
  };

  return (
    <SettingsScreen title="Read prompts aloud" subtitle="Hear a question, then answer it">
      <SettingsCard>
        <Pressable
          style={styles.row}
          onPress={() => void toggle(!enabled)}
          disabled={!hydrated}
          accessible={false}
        >
          <Text style={[type.body, { color: colors.textPrimary }]}>Read prompts aloud</Text>
          <Switch
            value={enabled}
            onValueChange={toggle}
            disabled={!hydrated}
            accessibilityLabel="Read prompts aloud"
            hitSlop={SWITCH_SLOP}
            trackColor={{ false: colors.switchTrackOff, true: colors.primary }}
            thumbColor={colors.switchThumb}
            ios_backgroundColor={colors.switchTrackOff}
          />
        </Pressable>
      </SettingsCard>
      {error ? <InlineError message={error} style={styles.error} /> : null}
      <Text style={[type.caption, styles.note, { color: colors.textMuted }]}>When enabled, a question opened from Home shows Listen above Record. Tap it to hear the question read aloud; recording starts as soon as it ends. Nothing plays unless you tap Listen. GoodParts doesn’t send the question to a speech service; your phone’s own speech engine reads it.</Text>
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
