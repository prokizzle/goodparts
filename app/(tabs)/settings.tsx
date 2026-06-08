import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';

interface RowProps {
  icon: string; title: string; subtitle?: string; value?: string;
  toggle?: boolean; destructive?: boolean; last?: boolean; badge?: string; onPress?: () => void;
}

function Row({ icon, title, subtitle, value, toggle, destructive, last, badge, onPress }: RowProps) {
  return (
    <TouchableOpacity style={[styles.row, !last && styles.rowBorder]} onPress={onPress} activeOpacity={onPress ? 0.7 : 1} disabled={!onPress && toggle === undefined}>
      <View style={styles.rowIcon}><Text style={{ fontSize: 14 }}>{icon}</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, destructive && { color: Colors.error }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View> : null}
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {toggle !== undefined ? (
        <View style={[styles.toggle, toggle && styles.toggleOn]}><View style={[styles.toggleKnob, toggle && styles.toggleKnobOn]} /></View>
      ) : null}
      {onPress && toggle === undefined ? <Text style={styles.chevron}>›</Text> : null}
    </TouchableOpacity>
  );
}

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

        <Section title="Practice">
          <Row icon="🔔" title="Reminders & rhythms" subtitle="Morning - 7:30am - weekdays" onPress={() => {}} />
          <Row icon="🍃" title="Prompts library" subtitle="14 selected" onPress={() => {}} />
          <Row icon="👤" title="Parts management" subtitle="Rename, merge, archive" last onPress={() => {}} />
        </Section>

        <Section title="Appearance">
          <Row icon="🌙" title="Theme" value="Light" onPress={() => {}} />
          <Row icon="✏️" title="Display & typography" subtitle="Text size, density" last onPress={() => {}} />
        </Section>

        <Section title="Privacy & data">
          <Row icon="🛡" title="Privacy & data" subtitle="On-device · E2E encrypted" onPress={() => {}} />
          <Row icon="☁️" title="Sync & backup" value="iCloud" onPress={() => {}} />
          <Row icon="🔒" title="App lock" value="Face ID" onPress={() => {}} />
          <Row icon="📥" title="Export your data" subtitle="JSON · audio · transcripts" last onPress={() => {}} />
        </Section>

        <Section title="Subscription">
          <Row icon="✦" title="GoodParts Plus" subtitle="Renews Jun 14 - $4.99/mo" badge="Active" onPress={() => {}} />
          <Row icon="💜" title="Send feedback" onPress={() => {}} />
          <Row icon="❓" title="Help & guides" last onPress={() => {}} />
        </Section>

        <Section>
          <Row icon="🚪" title="Sign out" destructive last />
        </Section>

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
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  rowBorder: { borderBottomWidth: 0.5, borderBottomColor: Colors.hairline },
  rowIcon: { width: 30, height: 30, borderRadius: 8, backgroundColor: Colors.primary + '10', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: Typography.body.fontFamily, fontSize: 15, color: '#1A1A1A' },
  rowSubtitle: { fontFamily: Typography.caption.fontFamily, fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  rowValue: { fontFamily: Typography.caption.fontFamily, fontSize: 14, color: Colors.textSecondary },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: Colors.primary + '14' },
  badgeText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 10, fontWeight: '600', color: Colors.primary, letterSpacing: 1 },
  chevron: { fontSize: 18, color: 'rgba(46,59,42,0.3)' },
  toggle: { width: 50, height: 30, borderRadius: 15, backgroundColor: 'rgba(120,120,128,0.18)' },
  toggleOn: { backgroundColor: Colors.primary },
  toggleKnob: { position: 'absolute', top: 2, left: 2, width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff' },
  toggleKnobOn: { left: 22 },
  footer: { fontFamily: Typography.caption.fontFamily, fontSize: 11, color: Colors.textMuted, textAlign: 'center', paddingVertical: 16 },
});
