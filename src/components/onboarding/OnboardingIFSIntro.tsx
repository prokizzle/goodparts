import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Radius } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { STEP_COPY } from './onboardingCopy';

interface OnboardingIFSIntroProps {
  onNext: () => void;
}

const copy = STEP_COPY[1];

export function OnboardingIFSIntro({ onNext }: OnboardingIFSIntroProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
          (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
      <Text style={[type.display, { fontSize: 30, marginTop: 10 }]}>
        There are no bad parts<Text style={{ color: colors.accent }}>.</Text>
      </Text>
      <Text style={[type.subheadline, { marginTop: 14, color: colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <View
        style={styles.orbit}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.orbitRing, { width: 180, height: 180, borderRadius: 90 }]} />
        <View style={[styles.orbitRing, { width: 260, height: 260, borderRadius: 130 }]} />
        <View style={styles.orbitCore}><Text style={styles.orbitCoreText}>Self</Text></View>
        <View style={[styles.orbitNode, { top: 20, left: '30%', backgroundColor: colors.manager }]} />
        <View style={[styles.orbitNode, { top: 100, right: 10, backgroundColor: colors.firefighter }]} />
        <View style={[styles.orbitNode, { bottom: 30, left: '25%', backgroundColor: colors.exile }]} />
      </View>
      <TouchableOpacity
        style={styles.cta}
        onPress={onNext}
        activeOpacity={0.85}
        accessibilityRole="button"
      >
        <Text style={styles.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) => StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: Radius.xl, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: type.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
  orbit: { height: 260, marginTop: 28, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  orbitRing: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(46,59,42,0.12)', borderStyle: 'dashed' as any },
  orbitCore: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent + '22', alignItems: 'center', justifyContent: 'center' },
  // GOO-438: "Self" (12px) is informational text inside the accent tint —
  // accentText clears 4.5:1 on the composited accent+'22' host; the tint fill
  // above stays accent.
  orbitCoreText: { fontFamily: type.captionBold.fontFamily, fontSize: 12, fontWeight: '600', color: colors.accentText },
  orbitNode: { position: 'absolute', width: 16, height: 16, borderRadius: 8 },
});
