import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Typography } from '../../src/design-tokens/typography';
import {
  SettingsScreen,
  SettingsCard,
} from '../../src/components/settings/SettingsScreen';

type Scheme = 'light' | 'dark' | 'system';

const OPTIONS: { value: Scheme; icon: string; label: string }[] = [
  { value: 'system', icon: '🌗', label: 'System' },
  { value: 'light', icon: '☀️', label: 'Light' },
  { value: 'dark', icon: '🌙', label: 'Dark' },
];

export default function ThemeSettingsScreen() {
  const { scheme, setScheme, colors } = useTheme();

  return (
    <SettingsScreen title="Theme" subtitle="How GoodParts looks">
      <SettingsCard>
        {OPTIONS.map((option, index) => {
          const selected = scheme === option.value;
          const isLast = index === OPTIONS.length - 1;
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={0.6}
              onPress={() => setScheme(option.value)}
              style={[
                styles.row,
                !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
              ]}
            >
              <Text style={styles.icon}>{option.icon}</Text>
              <Text style={[Typography.body, styles.label, { color: colors.textPrimary }]}>
                {option.label}
              </Text>
              {selected ? (
                <Text style={[styles.check, { color: colors.primary }]}>✓</Text>
              ) : (
                <View style={styles.checkSpacer} />
              )}
            </TouchableOpacity>
          );
        })}
      </SettingsCard>

      <Text style={[Typography.caption, styles.helper, { color: colors.textMuted }]}>
        System follows your device appearance.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 14,
  },
  icon: {
    fontSize: 20,
    width: 26,
    textAlign: 'center',
  },
  label: {
    flex: 1,
  },
  check: {
    fontSize: 18,
    fontWeight: '600',
    width: 20,
    textAlign: 'center',
  },
  checkSpacer: {
    width: 20,
  },
  helper: {
    paddingHorizontal: 4,
    marginTop: 2,
  },
});
