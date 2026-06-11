import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { STEP_COPY, HOW_IT_WORKS_STEPS } from './onboardingCopy';

interface OnboardingHowItWorksProps {
  onNext: () => void;
}

const copy = STEP_COPY[2];

export function OnboardingHowItWorks({ onNext }: OnboardingHowItWorksProps) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[Typography.display, { fontSize: 30, marginTop: 10 }]}>
        Speak, then listen<Text style={{ color: Colors.accent }}>.</Text>
      </Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {HOW_IT_WORKS_STEPS.map((s, i) => (
          <View
            key={i}
            style={[
              styles.howStep,
              i === 0 && { backgroundColor: Colors.primary + '14', borderColor: Colors.primary + '33' },
            ]}
          >
            <View style={[styles.howStepIcon, i === 0 && { backgroundColor: Colors.primary }]}>
              <Text style={{ fontSize: 20 }}>{s.icon}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[Typography.headline, { color: i === 0 ? Colors.primary : Colors.textPrimary }]}>
                {s.title}
              </Text>
              <Text style={[Typography.caption, { color: Colors.textSecondary, marginTop: 2 }]}>
                {s.desc}
              </Text>
            </View>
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
  howStep: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  howStepIcon: { width: 46, height: 46, borderRadius: 12, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
});
