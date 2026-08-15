import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { STEP_COPY, HOW_IT_WORKS_STEPS } from './onboardingCopy';

interface OnboardingHowItWorksProps {
  onNext: () => void;
}

const copy = STEP_COPY[2];

export function OnboardingHowItWorks({ onNext }: OnboardingHowItWorksProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
          (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
      <Text style={[type.display, { fontSize: 30, marginTop: 10 }]}>
        Speak, then listen<Text style={{ color: colors.accent }}>.</Text>
      </Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {HOW_IT_WORKS_STEPS.map((s, i) => (
          <View
            key={i}
            style={[
              styles.howStep,
              i === 0 && { backgroundColor: colors.primary + '14', borderColor: colors.primary + '33' },
            ]}
          >
            <View style={[styles.howStepIcon, i === 0 && { backgroundColor: colors.primary }]}>
              <GoodPartsIcon name={s.icon} size={20} color={i === 0 ? colors.textOnPrimary : colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[type.headline, { color: i === 0 ? colors.primary : colors.textPrimary }]}>
                {s.title}
              </Text>
              <Text style={[type.caption, { color: colors.textSecondary, marginTop: 2 }]}>
                {s.desc}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={styles.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    screen: { padding: 32, paddingBottom: 160 },
    cta: { marginTop: 32, height: 54, borderRadius: Radius.xl, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
    ctaText: { fontFamily: type.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
    howStep: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 0.5, borderColor: colors.hairline },
    howStepIcon: { width: 46, height: 46, borderRadius: Radius.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  });
