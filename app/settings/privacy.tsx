import React from 'react';
import { Alert, Linking, TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Spacing } from '../../src/design-tokens/spacing';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon, type GoodPartsIconName } from '../../src/components/GoodPartsIcon';

import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { HEALTH_PRIVACY_URL, PRIVACY_REQUEST_URL } from '../../src/services/cloudDisclosure';

type PrivacyBlock = {
  icon: GoodPartsIconName;
  heading: string;
  body: string;
};

const BLOCKS: PrivacyBlock[] = [
  {
    icon: 'mic',
    heading: 'Your recordings',
    body: 'Cloud recordings go through Supabase to AssemblyAI (EU). Journal text is stored and analysed using Google Cloud, Vercel AI Gateway and its listed inference providers. We do not permit training on your journal content.',
  },
  {
    icon: 'lock',
    heading: 'Encrypted in transit',
    body: 'Entries sync over an encrypted connection. Your account controls access; service providers process the data needed to run your journal.',
  },
  {
    icon: 'sparkles',
    heading: 'Your data, your call',
    body: 'You can export currently loaded journal data as JSON from Settings, then Export your data. Older or unloaded records may be missing.',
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
      <SettingsCard>
        <View style={styles.cardBody}>
          <Text style={[type.headline, { color: colors.textPrimary }]}>Your privacy rights</Text>
          <Text style={[type.body, { color: colors.textSecondary }]}>Request access, a recipient list, withdrawal of future collection or sharing, deletion, or an appeal. Account-wide requests are handled by our privacy team. Until withdrawal is confirmed, stop submitting entries and disconnect GoodParts in ChatGPT settings. Do not include journal content or passwords in email.</Text>
          <TouchableOpacity activeOpacity={ActiveOpacity} accessibilityRole="link" onPress={() => { void Linking.openURL(PRIVACY_REQUEST_URL).catch(() => Alert.alert('Privacy request', 'Email privacy@feelingmindful.com. Do not include journal content or passwords.')); }} style={{ paddingVertical: Spacing.lg }}>
            <Text style={[type.body, { color: colors.primary }]}>Request withdrawal or exercise privacy rights</Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={ActiveOpacity} accessibilityRole="link" onPress={() => { void Linking.openURL(HEALTH_PRIVACY_URL).catch(() => Alert.alert('Consumer health privacy', HEALTH_PRIVACY_URL)); }} style={{ paddingVertical: Spacing.lg }}>
            <Text style={[type.body, { color: colors.primary }]}>Consumer health data privacy policy</Text>
          </TouchableOpacity>
          <Text selectable style={[type.caption, { color: colors.textSecondary }]}>privacy@feelingmindful.com</Text>
        </View>
      </SettingsCard>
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
