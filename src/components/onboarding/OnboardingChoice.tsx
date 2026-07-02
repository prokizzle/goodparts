import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

/** A single tappable card option. `dot` (optional) paints a small trailing role dot. */
export interface OnboardingChoiceOption {
  label: string;
  dot?: string;
}

interface OnboardingChoiceProps {
  eyebrow: string;
  /** Rendered as the display headline; a trailing "?" is tinted with the accent. */
  headline: string;
  subCopy: string;
  ctaLabel: string;
  options: readonly OnboardingChoiceOption[];
  initialIndex?: number;
  /** Fires the selected option index when the CTA is pressed. */
  onSelect: (index: number) => void;
}

/**
 * Shared card/radio picker for one-tap onboarding questions (first part, focus…).
 * Colors come from useTheme so dark mode applies. Pure presentation — the caller
 * maps the returned index to whatever domain value it needs.
 */
export function OnboardingChoice({
  eyebrow,
  headline,
  subCopy,
  ctaLabel,
  options,
  initialIndex = 0,
  onSelect,
}: OnboardingChoiceProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [selected, setSelected] = useState(initialIndex);

  const endsWithQ = headline.endsWith('?');
  const headText = endsWithQ ? headline.slice(0, -1) : headline;

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{eyebrow}</Text>
      <Text style={[Typography.display, { fontSize: 26, marginTop: 10 }]}>
        {headText}
        {endsWithQ ? <Text style={{ color: colors.accent }}>?</Text> : null}
      </Text>
      {subCopy ? (
        <Text style={[Typography.subheadline, { marginTop: 10, color: colors.textSecondary }]}>
          {subCopy}
        </Text>
      ) : null}
      <View style={{ marginTop: 24, gap: 10 }}>
        {options.map((opt, i) => (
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
                <Text style={[Typography.title2, { fontSize: 18 }]}>{opt.label}</Text>
                {opt.dot ? <View style={[styles.partDot, { backgroundColor: opt.dot }]} /> : null}
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={() => onSelect(selected)} activeOpacity={0.85}>
        <Text style={styles.ctaText}>{ctaLabel}</Text>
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
