import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { STEP_COPY } from './onboardingCopy';

interface OnboardingIFSIntroProps {
  onNext: () => void;
}

const copy = STEP_COPY[1];

export function OnboardingIFSIntro({ onNext }: OnboardingIFSIntroProps) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>
        There are no bad parts<Text style={{ color: Colors.accent }}>.</Text>
      </Text>
      <Text style={[Typography.subheadline, { marginTop: 14, color: Colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <View style={styles.orbit}>
        <View style={[styles.orbitRing, { width: 180, height: 180, borderRadius: 90 }]} />
        <View style={[styles.orbitRing, { width: 260, height: 260, borderRadius: 130 }]} />
        <View style={styles.orbitCore}><Text style={styles.orbitCoreText}>Self</Text></View>
        <View style={[styles.orbitNode, { top: 20, left: '30%', backgroundColor: Colors.manager }]} />
        <View style={[styles.orbitNode, { top: 100, right: 10, backgroundColor: Colors.firefighter }]} />
        <View style={[styles.orbitNode, { bottom: 30, left: '25%', backgroundColor: Colors.exile }]} />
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
  orbit: { height: 260, marginTop: 28, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  orbitRing: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(46,59,42,0.12)', borderStyle: 'dashed' as any },
  orbitCore: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.accent + '22', alignItems: 'center', justifyContent: 'center' },
  orbitCoreText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 12, fontWeight: '600', color: Colors.accent },
  orbitNode: { position: 'absolute', width: 16, height: 16, borderRadius: 8 },
});
