import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Typography } from '../../src/design-tokens/typography';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';

type PrivacyBlock = {
  emoji: string;
  heading: string;
  body: string;
};

const BLOCKS: PrivacyBlock[] = [
  {
    emoji: '🎙️',
    heading: 'On-device transcription',
    body: 'Your voice is transcribed locally on your phone with an on-device model. Audio is not uploaded for transcription.',
  },
  {
    emoji: '🔒',
    heading: 'Encrypted in transit',
    body: 'Entries sync to your private cloud space over an encrypted connection, readable only by your account.',
  },
  {
    emoji: '🧠',
    heading: 'Your data, your call',
    body: 'You can export everything as JSON at any time from Settings → Export your data.',
  },
  {
    emoji: '🚫',
    heading: 'No ads, no selling',
    body: 'GoodParts is funded by subscriptions. We never sell your data or show ads.',
  },
];

export default function PrivacyScreen() {
  const { colors } = useTheme();

  return (
    <SettingsScreen title="Privacy & data" subtitle="Your words stay yours">
      {BLOCKS.map((block) => (
        <SettingsCard key={block.heading}>
          <View style={styles.cardBody}>
            <View style={styles.headingRow}>
              <Text style={styles.emoji}>{block.emoji}</Text>
              <Text style={[Typography.headline, styles.heading, { color: colors.textPrimary }]}>
                {block.heading}
              </Text>
            </View>
            <Text style={[Typography.body, { color: colors.textSecondary }]}>{block.body}</Text>
          </View>
        </SettingsCard>
      ))}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  cardBody: { padding: 18 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  emoji: { fontSize: 22, lineHeight: 26 },
  heading: { flex: 1 },
});
