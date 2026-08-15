import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { STEP_COPY } from './onboardingCopy';

interface OnboardingWelcomeProps {
  onNext: () => void;
}

const copy = STEP_COPY[0];

export function OnboardingWelcome({ onNext }: OnboardingWelcomeProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(type);
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      {/* Decorative — the lone "g" inside would otherwise be announced by screen readers. */}
      <View
        style={styles.constellation}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.constDot, { backgroundColor: '#c4956a', top: 40, left: '30%', width: 32, height: 32 }]} />
        <View style={[styles.constDot, { backgroundColor: '#5c6b5a', top: 100, left: '60%', width: 24, height: 24 }]} />
        <View style={[styles.constDot, { backgroundColor: '#c45b4a', top: 80, left: '15%', width: 20, height: 20 }]} />
        <View style={[styles.constDot, { backgroundColor: '#8b6b5a', top: 160, left: '45%', width: 28, height: 28 }]} />
        <View style={[styles.constDot, { backgroundColor: '#7a8b6e', top: 140, left: '75%', width: 22, height: 22 }]} />
        <View style={[styles.constCore, { left: '40%', top: 90, backgroundColor: colors.accent }]}>
          <Text style={[styles.coreText, { color: colors.textOnPrimary }]}>g</Text>
        </View>
      </View>
      <View style={{ flex: 1 }} />
      <Text style={[type.sectionEyebrow, { textAlign: 'center', color: colors.textSecondary }]}>
        {copy.eyebrow}
      </Text>
      {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
          (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
      {/* GOO-443: fontSize override owns its lineHeight too — inheriting the
          scaled display line box put a 36pt face in a 34.2pt box at the small
          text step. */}
      <Text style={[type.display, { textAlign: 'center', fontSize: 36, lineHeight: 45 }]}>
        You are many parts<Text style={{ color: colors.accent }}>.</Text>
      </Text>
      <Text style={[type.subheadline, { textAlign: 'center', marginTop: 14, maxWidth: 300, alignSelf: 'center', color: colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <TouchableOpacity style={[styles.cta, { backgroundColor: colors.primary }]} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={[styles.ctaText, { color: colors.textOnPrimary }]}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

// Factory (not a module-level StyleSheet) because the font families come from the
// themed typography, which only exists inside the hook.
const makeStyles = (type: ReturnType<typeof useTheme>['type']) => StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: Radius.xl, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: type.headline.fontFamily, fontSize: 15, fontWeight: '700' },
  constellation: { height: 220, position: 'relative' },
  constDot: { position: 'absolute', borderRadius: 50, opacity: 0.7 },
  constCore: { position: 'absolute', width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 24px rgba(196,149,106,0.4)' },
  coreText: { fontFamily: type.title2.fontFamily, fontSize: 22 },
});
