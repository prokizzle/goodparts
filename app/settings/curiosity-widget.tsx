import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text } from 'react-native';
import { SettingsCard, SettingsScreen } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { useTheme } from '../../src/theme/ThemeContext';
import { HitTarget, Spacing } from '../../src/design-tokens/spacing';
import { getCuriosityWidgetEnabled, setCuriosityWidgetEnabled } from '../../src/services/curiosityWidget';

export default function CuriosityWidgetSettingsScreen() {
  const { colors, type } = useTheme();
  const [enabled, setEnabled] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changing = useRef(false);

  useEffect(() => {
    let active = true;
    void getCuriosityWidgetEnabled()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {
        if (active) setError('Couldn’t read this setting. Try again.');
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (next: boolean) => {
    if (!hydrated || changing.current) return;
    changing.current = true;
    setError(null);
    try {
      await setCuriosityWidgetEnabled(next);
      setEnabled(next);
    } catch {
      setError('Couldn’t change this setting. Please try again.');
    } finally {
      changing.current = false;
    }
  };

  return (
    <SettingsScreen title="Today's question widget" subtitle="A gentle question, ready when you are.">
      <SettingsCard>
        <Pressable style={styles.row} onPress={() => void handleToggle(!enabled)} disabled={!hydrated} accessible={false}>
          <Text style={[type.body, { color: colors.textPrimary }]}>Show today's question</Text>
          <Switch
            value={enabled}
            onValueChange={handleToggle}
            disabled={!hydrated}
            accessibilityLabel="Show today's question"
            trackColor={{ false: colors.switchTrackOff, true: colors.primary }}
            thumbColor={colors.switchThumb}
            ios_backgroundColor={colors.switchTrackOff}
          />
        </Pressable>
      </SettingsCard>
      {error ? <InlineError message={error} style={styles.error} /> : null}
      <Text style={[type.caption, styles.note, { color: colors.textMuted }]}>
        Add Today's question from the iPhone Home Screen widget gallery. When App lock is on, the widget shows a private placeholder.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: HitTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.lg },
  error: { marginBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
  note: { paddingHorizontal: Spacing.xs },
});
