import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { stepCopyFor } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';

interface OnboardingIFSIntroProps {
  onNext: () => void;
}

const copy = stepCopyFor('ifs_intro');

const ORBIT_HEIGHT = 260;
const INNER_RING = 180;
const OUTER_RING = 260;
const CORE_SIZE = 44;
const NODE_SIZE = 16;

export function OnboardingIFSIntro({ onNext }: OnboardingIFSIntroProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* Decorative punctuation (WCAG 1.4.3 decoration exemption) on the view's one accent. */}
      <Text style={[type.display, base.headline, { fontSize: 30 }]}>
        There are no bad parts<Text style={base.accentMark}>.</Text>
      </Text>
      <Text style={[type.subheadline, styles.subCopy, { color: colors.textSecondary }]}>{copy.subCopy}</Text>
      <View
        style={styles.orbit}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.orbitRing, styles.innerRing, { borderColor: colors.hairlineStrong }]} />
        <View style={[styles.orbitRing, styles.outerRing, { borderColor: colors.hairlineStrong }]} />
        {/* Self sits on the view's accent (primary). The three nodes are IFS role
            colors — semantic data, not decoration. */}
        <View style={[styles.orbitCore, { backgroundColor: `${colors.primary}22` }]}>
          <Text style={[type.captionBold, { color: colors.primary }]}>Self</Text>
        </View>
        <View style={[styles.orbitNode, { top: 20, left: '30%', backgroundColor: colors.manager }]} />
        <View style={[styles.orbitNode, { top: 100, right: 10, backgroundColor: colors.firefighter }]} />
        <View style={[styles.orbitNode, { bottom: 30, left: '25%', backgroundColor: colors.exile }]} />
      </View>
      <TouchableOpacity style={base.cta} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  subCopy: { marginTop: Spacing.md },
  orbit: { height: ORBIT_HEIGHT, marginTop: Spacing.xxl, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  orbitRing: { position: 'absolute', borderWidth: 1, borderStyle: 'dashed' },
  innerRing: { width: INNER_RING, height: INNER_RING, borderRadius: INNER_RING / 2 },
  outerRing: { width: OUTER_RING, height: OUTER_RING, borderRadius: OUTER_RING / 2 },
  orbitCore: { width: CORE_SIZE, height: CORE_SIZE, borderRadius: CORE_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  orbitNode: { position: 'absolute', width: NODE_SIZE, height: NODE_SIZE, borderRadius: NODE_SIZE / 2 },
});
