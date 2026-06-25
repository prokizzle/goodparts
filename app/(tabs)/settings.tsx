import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { SettingsRow } from '../../src/components/settings/SettingsRow';
import { SETTINGS_SECTIONS } from '../../src/components/settings/settingsConfig';

function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text> : null}
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }}>
        <View style={styles.header}>
          <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>SETTINGS</Text>
        </View>

        <View style={styles.profileCard}>
          <View style={styles.avatar}><Text style={styles.avatarText}>G</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={[Typography.title2, { color: '#1A1A1A' }]}>GoodParts</Text>
            <Text style={[Typography.caption, { color: Colors.textSecondary, marginTop: 3, fontStyle: 'italic' }]}>12 entries · 6 parts</Text>
          </View>
          <View style={styles.plusPill}><Text style={styles.plusText}>Plus</Text></View>
        </View>

        {SETTINGS_SECTIONS.map((section, sIdx) => (
          <Section key={sIdx} title={section.title}>
            {section.rows.map((row, rIdx) => (
              <SettingsRow
                key={row.title}
                icon={row.icon}
                title={row.title}
                subtitle={row.subtitle}
                value={row.value}
                badge={row.badge}
                destructive={row.destructive}
                last={rIdx === section.rows.length - 1}
                onPress={
                  row.route
                    ? () => router.push(row.route!)
                    : row.hasAction
                      ? () => {}
                      : undefined
                }
              />
            ))}
          </Section>
        ))}

        <Text style={styles.footer}>GoodParts · Version 2.0 · From Feeling Mindful Labs</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  header: { paddingHorizontal: 24, paddingBottom: 16 },
  profileCard: {
    marginHorizontal: 18, marginBottom: 22, padding: 18, borderRadius: 16,
    backgroundColor: Colors.surfaceCard, flexDirection: 'row', alignItems: 'center', gap: 14,
    borderWidth: 0.5, borderColor: Colors.hairline, boxShadow: '0 2px 8px rgba(46,59,42,0.04)',
  },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: Typography.title2.fontFamily, fontSize: 22, color: Colors.textOnPrimary },
  plusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: Colors.accent + '22' },
  plusText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 10, fontWeight: '700', color: Colors.accent, letterSpacing: 1 },
  section: { marginBottom: 22, paddingHorizontal: 18 },
  sectionTitle: { fontFamily: Typography.captionBold.fontFamily, fontSize: 11, fontWeight: '600', color: Colors.textSecondary, letterSpacing: 1.5, paddingLeft: 4, marginBottom: 8 },
  sectionCard: { backgroundColor: Colors.surfaceCard, borderRadius: 14, overflow: 'hidden', borderWidth: 0.5, borderColor: Colors.hairline, boxShadow: '0 1px 2px rgba(46,59,42,0.03)' },
  footer: { fontFamily: Typography.caption.fontFamily, fontSize: 11, color: Colors.textMuted, textAlign: 'center', paddingVertical: 16 },
});
