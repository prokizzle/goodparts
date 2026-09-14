import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SettingsScreen, SettingsCard, SettingsGroupLabel } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useTheme } from '../../src/theme/ThemeContext';
import { Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';

type SizeOption = {
  value: 'small' | 'medium' | 'large';
  label: string;
  previewSize: number;
};

const OPTIONS: SizeOption[] = [
  { value: 'small', label: 'Small', previewSize: 14 },
  { value: 'medium', label: 'Medium', previewSize: 16 },
  { value: 'large', label: 'Large', previewSize: 18 },
];

export default function DisplaySettingsScreen() {
  const { textSize, setTextSize, textScale, colors, type } = useTheme();

  const sampleSize = Math.round(16 * textScale);
  const sampleLineHeight = Math.round(24 * textScale);

  return (
    <SettingsScreen title="Display" subtitle="Text size">
      <SettingsGroupLabel>Text size</SettingsGroupLabel>
      <SettingsCard>
        {OPTIONS.map((option, index) => {
          const selected = option.value === textSize;
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={ActiveOpacity}
              onPress={() => setTextSize(option.value)}
              // Radio, not button: sizes are an exclusive choice, and the
              // checkmark icon is hidden from VoiceOver — {checked} is the only
              // way to hear which size is active.
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={[
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
              ]}
            >
              <Text
                // GOO-443: the preview label owns its full pair — a fixed
                // fontSize inheriting the SCALED body line box goes tight at
                // the small step (18pt face in a 21.6pt box).
                style={[
                  type.body,
                  {
                    color: colors.textPrimary,
                    fontSize: option.previewSize,
                    lineHeight: Math.round(option.previewSize * 1.4),
                  },
                ]}
              >
                {option.label}
              </Text>
              {selected ? (
                <GoodPartsIcon name="check" size={16} color={colors.primary} style={styles.check} />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </SettingsCard>

      <SettingsGroupLabel>Preview</SettingsGroupLabel>
      <SettingsCard>
        <View style={styles.previewBody}>
          <Text
            style={[
              type.body,
              { color: colors.textPrimary, fontSize: sampleSize, lineHeight: sampleLineHeight },
            ]}
          >
            This is how your journal will read.
          </Text>
        </View>
      </SettingsCard>

      <Text style={[type.caption, { color: colors.textMuted }, styles.note]}>
        App-wide text scaling is still rolling out. Your choice is saved and previewed here in the meantime.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
  },
  check: {
    fontSize: 16,
    marginLeft: Spacing.md,
  },
  previewBody: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.xl,
  },
  note: {
    paddingHorizontal: Spacing.xs,
    marginTop: Spacing.xs,
  },
});
