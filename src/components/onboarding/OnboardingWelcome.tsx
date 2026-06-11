import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { STEP_COPY } from './onboardingCopy';

interface OnboardingWelcomeProps {
  onNext: () => void;
}

const copy = STEP_COPY[0];

export function OnboardingWelcome({ onNext }: OnboardingWelcomeProps) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.constellation}>
        <View style={[styles.constDot, { backgroundColor: '#c4956a', top: 40, left: '30%', width: 32, height: 32 }]} />
        <View style={[styles.constDot, { backgroundColor: '#5c6b5a', top: 100, left: '60%', width: 24, height: 24 }]} />
        <View style={[styles.constDot, { backgroundColor: '#c45b4a', top: 80, left: '15%', width: 20, height: 20 }]} />
        <View style={[styles.constDot, { backgroundColor: '#8b6b5a', top: 160, left: '45%', width: 28, height: 28 }]} />
        <View style={[styles.constDot, { backgroundColor: '#7a8b6e', top: 140, left: '75%', width: 22, height: 22 }]} />
        <View style={[styles.constCore, { left: '40%', top: 90 }]}>
          <Text style={styles.coreText}>g</Text>
        </View>
      </View>
      <View style={{ flex: 1 }} />
      <Text style={[Typography.sectionEyebrow, { textAlign: 'center', color: Colors.textSecondary }]}>
        {copy.eyebrow}
      </Text>
      <Text style={[Typography.display, { textAlign: 'center', fontSize: 36 }]}>
        You are many parts<Text style={{ color: Colors.accent }}>.</Text>
      </Text>
      <Text style={[Typography.subheadline, { textAlign: 'center', marginTop: 14, maxWidth: 300, alignSelf: 'center', color: Colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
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
  constellation: { height: 220, position: 'relative' },
  constDot: { position: 'absolute', borderRadius: 50, opacity: 0.7 },
  constCore: { position: 'absolute', width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 24px rgba(196,149,106,0.4)' },
  coreText: { fontFamily: Typography.title2.fontFamily, fontSize: 22, color: Colors.textOnPrimary },
});
