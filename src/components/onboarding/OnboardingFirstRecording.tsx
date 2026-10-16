import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { makeOnboardingStyles } from './onboardingStyles';
import { stepCopyFor, type FocusKey } from './onboardingCopy';
import { onboardingPreviewPrompts } from './onboardingPreviewPrompts';
import { IMPORT_COPY } from '../journalImport/journalImportCopy';

interface OnboardingFirstRecordingProps {
  firstPart: string | null;
  focus: FocusKey | null;
  /** Finishes onboarding on the chosen starter question, by its generated-prompt id (GOO-1109). */
  onStartFirstPrompt: (questionId: string) => void;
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
  // Built once for the mounted step: rebuilt each render, a step left open across local midnight
  // would reorder under the user. The answers are fixed by this step, so nothing is missed.
  const [questions] = useState(() => onboardingPreviewPrompts({ firstPart, focus }));
  // Today's question is chosen until another card is tapped (GOO-1109). Held by id, not position.
  const [selectedId, setSelectedId] = useState(questions[0].id);

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[type.display, base.headline, { fontSize: 28 }]} accessibilityRole="header">
        {copy.headline}
      </Text>
      <Text style={[type.subheadline, base.subCopy]}>{copy.subCopy}</Text>

      <View style={styles.promptList} accessibilityRole="radiogroup">
        {questions.map((question, index) => {
          const isSelected = selectedId === question.id;
          return (
            <TouchableOpacity
              key={question.id}
              style={[base.card, styles.promptCard, isSelected && base.cardSelected]}
              onPress={() => setSelectedId(question.id)}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected }}
              accessibilityLabel={`${index === 0 ? "Today's question" : 'Another starter question'}: ${question.text}`}
            >
              <View style={[base.radio, isSelected && base.radioSelected]}>
                {isSelected ? <GoodPartsIcon name="check" size={12} color={colors.textOnPrimary} /> : null}
              </View>
              <View style={styles.promptText}>
                <Text style={[type.microWide, { color: colors.textSecondary }]}>
                  {index === 0 ? "TODAY'S QUESTION" : 'ANOTHER STARTER QUESTION'}
                </Text>
                <Text style={[type.title2, styles.question, { color: colors.textPrimary }]}>{question.text}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[type.body, styles.explanation, { color: colors.textSecondary }]}>
        Start with the question you picked and talk in your own words. When you stop, GoodParts
        transcribes your entry and reflects on what it heard. You'll find the recording in your
        journal, and future questions can build on what you share.
      </Text>

      <TouchableOpacity
        style={base.cta}
        onPress={() => onStartFirstPrompt(selectedId)}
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
  // The shared choice card, top-aligned: a question can run to three lines beside the radio.
  promptCard: { alignItems: 'flex-start' },
  promptText: { flex: 1, gap: Spacing.sm },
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
