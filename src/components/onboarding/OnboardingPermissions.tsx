import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { AudioModule } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { STEP_COPY, PERMISSION_ITEMS } from './onboardingCopy';

interface OnboardingPermissionsProps {
  onNext: () => void;
}

const copy = STEP_COPY[3];

export function OnboardingPermissions({ onNext }: OnboardingPermissionsProps) {
  const { colors } = useTheme();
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

  const styles = makeStyles(colors);

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>
        We'll need your mic<Text style={{ color: colors.accent }}>.</Text>
      </Text>
      <Text style={[Typography.subheadline, { marginTop: 10, color: colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {PERMISSION_ITEMS.map((p, i) => (
          <View key={i} style={[styles.permCard, granted[i] && { borderColor: colors.success }]}>
            <View style={styles.permIcon}><GoodPartsIcon name={p.icon} size={20} color={colors.textPrimary} /></View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={Typography.headline}>{p.title}</Text>
                {p.required && (
                  <View style={styles.requiredBadge}>
                    <Text style={styles.requiredText}>Required</Text>
                  </View>
                )}
              </View>
              <Text style={[Typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>{p.desc}</Text>
            </View>
            {granted[i] ? (
              <View style={styles.permCheck}><GoodPartsIcon name="check" size={12} color="#fff" /></View>
            ) : (
              <TouchableOpacity style={styles.enableBtn} onPress={() => handleAllow(i)}>
                <Text style={styles.enableText}>Enable</Text>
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

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
  permCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: colors.surfaceCard, borderWidth: 0.5, borderColor: colors.hairline },
  permIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  requiredBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.primary + '14' },
  requiredText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 9, fontWeight: '600', color: colors.primary, letterSpacing: 1 },
  permCheck: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  enableBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.primary + '14' },
  enableText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 11, fontWeight: '600', color: colors.primary },
});
