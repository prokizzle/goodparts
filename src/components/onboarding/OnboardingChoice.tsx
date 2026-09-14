import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { makeOnboardingStyles } from './onboardingStyles';

/** A single tappable card option. `dot` (optional) paints a small trailing role dot. */
export interface OnboardingChoiceOption {
  label: string;
  dot?: string;
}

interface OnboardingChoiceProps {
  eyebrow: string;
  /** Rendered as the display headline; a trailing "?" is tinted with the view's accent. */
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
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const [selected, setSelected] = useState(initialIndex);

  const endsWithQ = headline.endsWith('?');
  const headText = endsWithQ ? headline.slice(0, -1) : headline;

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{eyebrow}</Text>
      {/* Decorative punctuation (WCAG 1.4.3 decoration exemption), tinted with the
          view's single accent — primary, which the selection and CTA already use. */}
      <Text style={[type.display, base.headline, { fontSize: 26 }]}>
        {headText}
        {endsWithQ ? <Text style={base.accentMark}>?</Text> : null}
      </Text>
      {subCopy ? <Text style={[type.subheadline, base.subCopy]}>{subCopy}</Text> : null}
      <View style={base.list}>
        {options.map((opt, i) => (
          <TouchableOpacity
            key={i}
            style={[base.card, selected === i && base.cardSelected]}
            onPress={() => setSelected(i)}
            activeOpacity={0.7}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === i }}
          >
            <View style={[base.radio, selected === i && base.radioSelected]}>
              {selected === i && <GoodPartsIcon name="check" size={12} color={colors.textOnPrimary} />}
            </View>
            <View style={styles.labelRow}>
              <Text style={type.title3}>{opt.label}</Text>
              {opt.dot ? <View style={[styles.dot, { backgroundColor: opt.dot }]} /> : null}
            </View>
          </TouchableOpacity>
        ))}
      </View>
      <TouchableOpacity
        style={base.cta}
        onPress={() => onSelect(selected)}
        activeOpacity={0.85}
        accessibilityRole="button"
      >
        <Text style={base.ctaText}>{ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const DOT_SIZE = 8;

const styles = StyleSheet.create({
  labelRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2 },
});
