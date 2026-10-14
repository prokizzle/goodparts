import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { makeOnboardingStyles } from './onboardingStyles';
import { stepCopyFor, type FocusKey } from './onboardingCopy';
import { onboardingPreviewPrompts } from './onboardingPreviewPrompts';
import { IMPORT_COPY } from '../journalImport/journalImportCopy';

interface OnboardingFirstRecordingProps {
  firstPart: string | null;
  focus: FocusKey | null;
  onStartFirstPrompt: () => void;
  onExploreFirst: () => void;
  /** Day-Zero seed without a microphone (GOO-621, GOO-784); absent where import is unavailable. */
  onImportPast?: () => void;
}

const copy = stepCopyFor('first_recording');

export function OnboardingFirstRecording({
  firstPart,
  focus,
  onStartFirstPrompt,
  onExploreFirst,
  onImportPast,
}: OnboardingFirstRecordingProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const questions = onboardingPreviewPrompts({ firstPart, focus });

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[type.display, base.headline, { fontSize: 28 }]} accessibilityRole="header">
        {copy.headline}
      </Text>
      <Text style={[type.subheadline, base.subCopy]}>{copy.subCopy}</Text>

      <View style={styles.promptList}>
        {questions.map((question, index) => (
          <View
            key={question}
            style={[styles.promptCard, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}
            accessible
            accessibilityLabel={`${index === 0 ? "Today's question" : 'Another starter question'}: ${question}`}
          >
            <Text style={[type.microWide, { color: colors.textSecondary }]}>
              {index === 0 ? "TODAY'S QUESTION" : 'ANOTHER STARTER QUESTION'}
            </Text>
            <Text style={[type.title2, styles.question, { color: colors.textPrimary }]}>{question}</Text>
          </View>
        ))}
      </View>

      <Text style={[type.body, styles.explanation, { color: colors.textSecondary }]}>
        Start with today's question and talk in your own words. When you stop, GoodParts
        transcribes your entry and reflects on what it heard. You'll find the recording in your
        journal, and future questions can build on what you share.
      </Text>

      <TouchableOpacity
        style={base.cta}
        onPress={onStartFirstPrompt}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={copy.ctaLabel}
        accessibilityHint="Opens your first question and its Record button"
      >
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.exploreButton}
        onPress={onExploreFirst}
        activeOpacity={0.7}
        accessibilityRole="button"
      >
        <Text style={[type.captionBold, { color: colors.textSecondary }]}>Explore the journal first</Text>
      </TouchableOpacity>

      {onImportPast ? (
        <TouchableOpacity
          style={styles.exploreButton}
          onPress={onImportPast}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityHint={IMPORT_COPY.entryHint}
        >
          <Text style={[type.captionBold, { color: colors.textSecondary }]}>{IMPORT_COPY.title}</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  promptCard: {
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  promptList: { marginTop: Spacing.xxl, gap: Spacing.md },
  question: { lineHeight: 27 },
  explanation: { marginTop: Spacing.lg },
  exploreButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.md,
  },
});
