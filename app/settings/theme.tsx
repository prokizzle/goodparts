import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { GoodPartsIcon, type GoodPartsIconName } from '../../src/components/GoodPartsIcon';
import {
  SettingsScreen,
  SettingsCard,
} from '../../src/components/settings/SettingsScreen';

type Scheme = 'light' | 'dark' | 'system';

const OPTIONS: { value: Scheme; icon: GoodPartsIconName; label: string }[] = [
  { value: 'system', icon: 'gear', label: 'System' },
  { value: 'light', icon: 'sun', label: 'Light' },
  { value: 'dark', icon: 'moon', label: 'Dark' },
];

export default function ThemeSettingsScreen() {
  const { scheme, setScheme, colors, type } = useTheme();

  return (
    <SettingsScreen title="Theme" subtitle="How GoodParts looks">
      <SettingsCard>
        {OPTIONS.map((option, index) => {
          const selected = scheme === option.value;
          const isLast = index === OPTIONS.length - 1;
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={ActiveOpacity}
              onPress={() => setScheme(option.value)}
              // The check glyph is hidden from the accessibility tree, so the
              // active theme must be announced via accessibilityState.
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={[
                styles.row,
                !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
              ]}
            >
              <GoodPartsIcon name={option.icon} size={20} color={colors.textPrimary} style={styles.icon} />
              <Text style={[type.body, styles.label, { color: colors.textPrimary }]}>
                {option.label}
              </Text>
              {selected ? (
                <GoodPartsIcon name="check" size={18} color={colors.primary} style={styles.check} />
              ) : (
                <View style={styles.checkSpacer} />
              )}
            </TouchableOpacity>
          );
        })}
      </SettingsCard>

      <Text style={[type.caption, styles.helper, { color: colors.textMuted }]}>
        System follows your device appearance.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.lg,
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
    width: 20,
    textAlign: 'center',
  },
  checkSpacer: {
    width: 20,
  },
  helper: {
    paddingHorizontal: Spacing.xs,
    marginTop: Spacing.xs,
  },
});
