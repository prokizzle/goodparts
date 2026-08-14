import React, { useState } from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { SettingsScreen, SettingsCard, SettingsGroupLabel } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useTheme } from '../../src/theme/ThemeContext';
import {
  cachedTranscriptionPreference,
  saveTranscriptionChoice,
  saveCloudConsent,
} from '../../src/services/transcriptionPreference';
import type { TranscriptionChoice } from '../../src/services/transcriptionPreferenceState';
import { prefetchWhisperModel } from '../../src/services/recording';

type EngineOption = {
  value: TranscriptionChoice;
  label: string;
  desc: string;
};

const OPTIONS: readonly EngineOption[] = [
  { value: 'cloud', label: 'Cloud · recommended', desc: 'Instant, with nothing to download.' },
  { value: 'onDevice', label: 'Private · on-device', desc: 'Never leaves your device and works offline. Downloads a ~148 MB model.' },
];

export default function TranscriptionSettingsScreen() {
  const { colors, type } = useTheme();
  // null (unchosen) resolves to the cloud default, so mirror that here.
  const [choice, setChoice] = useState<TranscriptionChoice>(
    cachedTranscriptionPreference().choice === 'onDevice' ? 'onDevice' : 'cloud',
  );

  const select = (next: TranscriptionChoice) => {
    setChoice(next);
    if (next === 'cloud') {
      // Switching to Cloud captures consent here (the second consent surface) so the
      // next off-device upload proceeds without a separate prompt.
      void saveTranscriptionChoice('cloud');
      void saveCloudConsent(Date.now());
    } else {
      // Switching to Private starts the on-device model download so it's ready to record.
      void saveTranscriptionChoice('onDevice');
      prefetchWhisperModel().catch(() => {});
    }
  };

  return (
    <SettingsScreen title="Transcription" subtitle="Where your words are transcribed">
      <SettingsGroupLabel>Engine</SettingsGroupLabel>
      <SettingsCard>
        {OPTIONS.map((option, index) => {
          const selected = option.value === choice;
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={0.7}
              onPress={() => select(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={[
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: colors.textPrimary }]}>{option.label}</Text>
                <Text style={[type.footnote, { color: colors.textSecondary, marginTop: 3 }]}>
                  {option.desc}
                </Text>
              </View>
              {selected ? (
                <GoodPartsIcon name="check" size={16} color={colors.primary} style={styles.check} />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </SettingsCard>

      <Text style={[type.caption, { color: colors.textMuted }, styles.note]}>
        With Cloud, your recording is sent securely off-device, transcribed, then deleted. It's
        never used to train AI. Private keeps everything on your device and works offline.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  check: { fontSize: 16, marginLeft: 12 },
  note: { paddingHorizontal: 4, marginTop: 2 },
});
