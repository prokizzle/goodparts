import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { stepCopyFor, HOW_IT_WORKS_STEPS } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';

interface OnboardingHowItWorksProps {
  onNext: () => void;
}

const copy = stepCopyFor('how_it_works');

export function OnboardingHowItWorks({ onNext }: OnboardingHowItWorksProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* Decorative punctuation (WCAG 1.4.3 decoration exemption) on the view's one
          accent — primary, shared with the highlighted first step and the CTA. */}
      <Text style={[type.display, base.headline, { fontSize: 30 }]}>
        Speak, then listen<Text style={base.accentMark}>.</Text>
      </Text>
      <View style={base.list}>
        {HOW_IT_WORKS_STEPS.map((s, i) => (
          <View
            key={i}
            style={[
              styles.howStep,
              { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
              i === 0 && { backgroundColor: `${colors.primary}14`, borderColor: `${colors.primary}33` },
            ]}
          >
            <View
              style={[styles.howStepIcon, { backgroundColor: i === 0 ? colors.primary : colors.surface }]}
            >
              <GoodPartsIcon name={s.icon} size={20} color={i === 0 ? colors.textOnPrimary : colors.textPrimary} />
            </View>
            <View style={styles.text}>
              <Text style={[type.headline, { color: i === 0 ? colors.primary : colors.textPrimary }]}>
                {s.title}
              </Text>
              <Text style={[type.caption, styles.desc, { color: colors.textSecondary }]}>{s.desc}</Text>
            </View>
          </View>
        ))}
      </View>
      <TouchableOpacity style={base.cta} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const ICON_TILE = 46;

const styles = StyleSheet.create({
  howStep: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 0.5,
  },
  howStepIcon: {
    width: ICON_TILE,
    height: ICON_TILE,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  desc: { marginTop: Spacing.xs },
});
