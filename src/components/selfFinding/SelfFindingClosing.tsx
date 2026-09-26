import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { APP_STANCE_NOTE } from '../../data/appStance';
import { VISIT_NOTE_MAX } from '../visit/visitDraft';
import { SELF_FINDING_COPY, SELF_FINDING_LABEL_WORDS } from './selfFindingCopy';
import type { SelfFindingDraft, SelfFindingLabel } from './selfFindingDraft';

/** Tall enough for a few lines, as the Visit's note is. */
const NOTE_MIN_HEIGHT = 112;

interface SelfFindingClosingProps {
  draft: SelfFindingDraft;
  /** Read-only once a save has gone out: the sent payload is frozen (selfFindingDraft.ts). */
  locked: boolean;
  onLabel: (label: SelfFindingLabel) => void;
  onNote: (note: string) => void;
}

/**
 * How a practice closes (GOO-706): an optional word and an optional note. The words are a radio
 * group in one tone, like the Visit's stance picker, so none reads as the better answer.
 */
export function SelfFindingClosing({ draft, locked, onLabel, onNote }: SelfFindingClosingProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View>
      <Text style={[type.headline, styles.heading]}>{SELF_FINDING_COPY.labelHeading}</Text>
      <Text style={[type.footnote, styles.hint]}>{SELF_FINDING_COPY.labelHint}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={SELF_FINDING_COPY.labelHeading} style={styles.group}>
        {SELF_FINDING_LABEL_WORDS.map((word) => {
          const checked = draft.label === word;
          return (
            <TouchableOpacity
              key={word}
              activeOpacity={ActiveOpacity}
              onPress={() => onLabel(word)}
              disabled={locked}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled: locked }}
              accessibilityHint={checked && !locked ? SELF_FINDING_COPY.labelClearHint : undefined}
              style={[styles.chip, checked && styles.chipChecked, locked && styles.locked]}
            >
              <Text style={[type.callout, styles.chipLabel, checked && styles.chipLabelChecked]}>{word}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {/* Hidden from the screen reader, which hears the field's own label instead of both. */}
      <Text
        style={[type.headline, styles.heading]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {SELF_FINDING_COPY.noteLabel}
      </Text>
      <TextInput
        value={draft.note}
        onChangeText={onNote}
        editable={!locked}
        multiline
        maxLength={VISIT_NOTE_MAX}
        textAlignVertical="top"
        placeholder={SELF_FINDING_COPY.notePlaceholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={SELF_FINDING_COPY.noteLabel}
        accessibilityState={{ disabled: locked }}
        style={[type.body, styles.note, locked && styles.locked]}
      />
      <Text style={[type.caption, styles.stanceNote]}>{APP_STANCE_NOTE}</Text>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    heading: { marginTop: Spacing.xxl },
    hint: { marginTop: Spacing.xs, marginBottom: Spacing.md, color: colors.textSecondary },
    group: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    // The Visit stance picker's chip.
    chip: {
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairlineStrong,
      backgroundColor: colors.surfaceCard,
    },
    chipChecked: { borderColor: colors.textPrimary, backgroundColor: colors.surface },
    chipLabel: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textSecondary },
    chipLabelChecked: { color: colors.textPrimary },
    note: {
      marginTop: Spacing.md,
      minHeight: NOTE_MIN_HEIGHT,
      padding: Spacing.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: Radius.lg,
      color: colors.textPrimary,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    locked: { opacity: 0.6 },
    stanceNote: { marginTop: Spacing.lg, color: colors.textMuted },
  });
