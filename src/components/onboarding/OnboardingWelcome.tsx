import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { stepCopyFor } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';

interface OnboardingWelcomeProps {
  onNext: () => void;
}

const copy = stepCopyFor('welcome');

const CONSTELLATION_HEIGHT = 220;
const CORE_SIZE = 48;

export function OnboardingWelcome({ onNext }: OnboardingWelcomeProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  return (
    <ScrollView contentContainerStyle={base.screen}>
      {/* Decorative — the lone "g" inside would otherwise be announced by screen readers.
          The dots are the IFS role palette (theme-resolved, so dark mode applies); the
          core sits on the view's one accent with no glow. */}
      <View
        style={styles.constellation}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.constDot, { backgroundColor: colors.firefighter, top: 40, left: '30%', width: 32, height: 32 }]} />
        <View style={[styles.constDot, { backgroundColor: colors.manager, top: 100, left: '60%', width: 24, height: 24 }]} />
        <View style={[styles.constDot, { backgroundColor: colors.protector, top: 80, left: '15%', width: 20, height: 20 }]} />
        <View style={[styles.constDot, { backgroundColor: colors.exile, top: 160, left: '45%', width: 28, height: 28 }]} />
        <View style={[styles.constDot, { backgroundColor: colors.selfEnergy, top: 140, left: '75%', width: 22, height: 22 }]} />
        <View style={[styles.constCore, { backgroundColor: colors.primary }]}>
          <Text style={[styles.coreText, { fontFamily: type.title2.fontFamily, color: colors.textOnPrimary }]}>g</Text>
        </View>
      </View>
      <View style={styles.spacer} />
      <Text style={[type.sectionEyebrow, styles.center, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* Decorative punctuation (WCAG 1.4.3 decoration exemption) on the view's one accent. */}
      {/* GOO-443: fontSize override owns its lineHeight too — inheriting the
          scaled display line box put a 36pt face in a 34.2pt box at the small
          text step. */}
      <Text style={[type.display, styles.center, { fontSize: 36, lineHeight: 45 }]}>
        You are many parts<Text style={base.accentMark}>.</Text>
      </Text>
      <Text style={[type.subheadline, styles.subCopy, { color: colors.textSecondary }]}>{copy.subCopy}</Text>
      <TouchableOpacity style={base.cta} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  constellation: { height: CONSTELLATION_HEIGHT, position: 'relative' },
  constDot: { position: 'absolute', borderRadius: Radius.pill, opacity: 0.7 },
  constCore: {
    position: 'absolute',
    left: '40%',
    top: 90,
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coreText: { fontSize: 22 },
  spacer: { flex: 1 },
  center: { textAlign: 'center' },
  subCopy: { textAlign: 'center', marginTop: Spacing.md, maxWidth: 300, alignSelf: 'center' },
});
