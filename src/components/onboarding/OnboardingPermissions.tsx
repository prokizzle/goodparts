import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { AudioModule } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { STEP_COPY, PERMISSION_ITEMS } from './onboardingCopy';

interface OnboardingPermissionsProps {
  onNext: () => void;
}

const copy = STEP_COPY[3];

export function OnboardingPermissions({ onNext }: OnboardingPermissionsProps) {
  const [granted, setGranted] = useState<Record<number, boolean>>({});

  const handleAllow = async (i: number) => {
    let ok = false;
    if (i === 0) {
      const mic = await AudioModule.requestRecordingPermissionsAsync();
      ok = mic.granted;
    } else if (i === 1) {
      const notif = await Notifications.requestPermissionsAsync();
      ok = notif.granted ?? notif.status === 'granted';
    } else {
      ok = true;
    }
    setGranted((prev) => ({ ...prev, [i]: ok }));
  };

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>
        We'll need your mic<Text style={{ color: Colors.accent }}>.</Text>
      </Text>
      <Text style={[Typography.subheadline, { marginTop: 10, color: Colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {PERMISSION_ITEMS.map((p, i) => (
          <View key={i} style={[styles.permCard, granted[i] && { borderColor: Colors.success }]}>
            <View style={styles.permIcon}><Text style={{ fontSize: 20 }}>{p.icon}</Text></View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={Typography.headline}>{p.title}</Text>
                {p.required && (
                  <View style={styles.requiredBadge}>
                    <Text style={styles.requiredText}>Required</Text>
                  </View>
                )}
              </View>
              <Text style={[Typography.caption, { color: Colors.textSecondary, marginTop: 2 }]}>{p.desc}</Text>
            </View>
            {granted[i] ? (
              <View style={styles.permCheck}><Text style={{ color: '#fff', fontSize: 12 }}>✓</Text></View>
            ) : (
              <TouchableOpacity style={styles.allowBtn} onPress={() => handleAllow(i)}>
                <Text style={styles.allowText}>Allow</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85}>
        <Text style={styles.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: 16, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, fontWeight: '700', color: Colors.textOnPrimary },
  permCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  permIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
  requiredBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: Colors.primary + '14' },
  requiredText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 9, fontWeight: '600', color: Colors.primary, letterSpacing: 1 },
  permCheck: { width: 26, height: 26, borderRadius: 13, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center' },
  allowBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: Colors.primary + '14' },
  allowText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 11, fontWeight: '600', color: Colors.primary },
});
