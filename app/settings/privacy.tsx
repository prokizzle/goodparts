import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Spacing } from '../../src/design-tokens/spacing';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon, type GoodPartsIconName } from '../../src/components/GoodPartsIcon';

type PrivacyBlock = {
  icon: GoodPartsIconName;
  heading: string;
  body: string;
};

const BLOCKS: PrivacyBlock[] = [
  {
    icon: 'mic',
    heading: 'Your recordings',
    body: 'Your voice is transcribed into text and is never used to train AI. On-device transcription keeps your audio on your phone and works offline.',
  },
  {
    icon: 'lock',
    heading: 'Encrypted in transit',
    body: 'Entries sync to your private cloud space over an encrypted connection, readable only by your account.',
  },
  {
    icon: 'sparkles',
    heading: 'Your data, your call',
    body: 'You can export everything as JSON at any time from Settings, then Export your data.',
  },
  {
    icon: 'alert',
    heading: 'No ads, no selling',
    body: 'GoodParts is funded by subscriptions. We never sell your data or show ads.',
  },
];

export default function PrivacyScreen() {
  const { colors, type } = useTheme();

  return (
    <SettingsScreen title="Privacy & data" subtitle="Your words stay yours">
      {BLOCKS.map((block) => (
        <SettingsCard key={block.heading}>
          <View style={styles.cardBody}>
            <View style={styles.headingRow}>
              {/* GOO-438: icon pairs with the heading beside it — accentText
                  (accent icons were 1.98:1 on the light surface card). */}
              <GoodPartsIcon name={block.icon} size={22} color={colors.accentText} />
              <Text style={[type.headline, styles.heading, { color: colors.textPrimary }]}>
                {block.heading}
              </Text>
            </View>
            <Text style={[type.body, { color: colors.textSecondary }]}>{block.body}</Text>
          </View>
        </SettingsCard>
      ))}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  cardBody: { padding: Spacing.xl },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.sm },
  heading: { flex: 1 },
});
