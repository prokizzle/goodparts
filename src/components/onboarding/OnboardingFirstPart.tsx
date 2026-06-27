import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { STEP_COPY, FIRST_PART_OPTIONS } from './onboardingCopy';

interface OnboardingFirstPartProps {
  onComplete: () => void;
}

const copy = STEP_COPY[4];

export function OnboardingFirstPart({ onComplete }: OnboardingFirstPartProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [selected, setSelected] = useState(0);

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[Typography.display, { fontSize: 26, marginTop: 10 }]}>
        Who shows up for you most often<Text style={{ color: colors.accent }}>?</Text>
      </Text>
      <Text style={[Typography.subheadline, { marginTop: 10, color: colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <View style={{ marginTop: 24, gap: 10 }}>
        {FIRST_PART_OPTIONS.map((p, i) => (
          <TouchableOpacity
            key={i}
            style={[styles.partCard, selected === i && styles.partCardSelected]}
            onPress={() => setSelected(i)}
            activeOpacity={0.7}
          >
            <View style={[styles.partRadio, selected === i && styles.partRadioSelected]}>
              {selected === i && <Text style={styles.partRadioCheck}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[Typography.title2, { fontSize: 18 }]}>{p.name}</Text>
                {p.role ? <View style={[styles.partDot, { backgroundColor: p.dot }]} /> : null}
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onComplete} activeOpacity={0.85}>
        <Text style={styles.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
  partCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: colors.surfaceCard, borderWidth: 1, borderColor: colors.hairline },
  partCardSelected: { borderColor: colors.primary, backgroundColor: colors.primary + '08' },
  partRadio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(46,59,42,0.18)', alignItems: 'center', justifyContent: 'center' },
  partRadioSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  partRadioCheck: { color: '#fff', fontSize: 12, fontWeight: '700' },
  partDot: { width: 8, height: 8, borderRadius: 4 },
});
