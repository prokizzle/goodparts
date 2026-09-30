import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { LETTER_COPY } from './letterCopy';
import { LETTER_TEXT_MAX, type LetterDraft, type LetterMode } from './letterDraft';
import { LetterChoiceGroup } from './LetterChoiceGroup';
import { ChangeLink } from './LetterSteps';

/** Tall enough for a few lines, so the field reads as room to write rather than a search box. */
const LETTER_MIN_HEIGHT = 160;

const MODE_CHOICES = [
  { key: 'write', label: LETTER_COPY.modeWrite },
  { key: 'record', label: LETTER_COPY.modeRecord },
] as const;

interface LetterComposerProps {
  /** Who the letter is to, as its header: "To The Critic". */
  addressee: string;
  draft: LetterDraft;
  /** Who and how are held while a save or a take holds the letter; the words while a save does. */
  whoLocked: boolean;
  textLocked: boolean;
  /** Under the field while the words are short of the minimum. */
  hint: string | null;
  onMode: (mode: LetterMode) => void;
  onText: (text: string) => void;
  onChange: () => void;
}

/**
 * The words (GOO-787): typed here, or said out loud with Record, which is fixed under the scroll
 * area (LetterRecordBar). A recorded letter is transcribed whole after the stop, as every take is.
 */
export function LetterComposer({ addressee, draft, whoLocked, textLocked, hint, onMode, onText, onChange }: LetterComposerProps) {
  const { colors, type } = useTheme();
  return (
    <View>
      {whoLocked ? null : <ChangeLink onPress={onChange} />}
      <Text style={[type.title2, styles.heading]} accessibilityRole="header">
        {addressee}
      </Text>
      <Text style={[type.headline, styles.modeHeading]}>{LETTER_COPY.modeHeading}</Text>
      <LetterChoiceGroup
        label={LETTER_COPY.modeHeading}
        choices={MODE_CHOICES}
        value={draft.mode}
        locked={whoLocked}
        onPick={(key) => onMode(key as LetterMode)}
      />
      {draft.mode === 'write' ? (
        <>
          <TextInput
            value={draft.text}
            onChangeText={onText}
            editable={!textLocked}
            multiline
            maxLength={LETTER_TEXT_MAX}
            textAlignVertical="top"
            placeholder={LETTER_COPY.letterPlaceholder}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={LETTER_COPY.letterLabel}
            accessibilityState={{ disabled: textLocked }}
            style={[
              type.body,
              styles.letter,
              { color: colors.textPrimary, borderColor: colors.hairline, backgroundColor: colors.surfaceCard },
              textLocked && styles.locked,
            ]}
          />
          {hint ? <Text style={[type.footnote, styles.hint, { color: colors.textSecondary }]}>{hint}</Text> : null}
        </>
      ) : (
        <Text style={[type.body, styles.hint, { color: colors.textSecondary }]}>{LETTER_COPY.recordHint}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: Spacing.sm },
  modeHeading: { marginTop: Spacing.xl },
  letter: {
    marginTop: Spacing.lg,
    minHeight: LETTER_MIN_HEIGHT,
    padding: Spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
  },
  locked: { opacity: 0.6 },
  hint: { marginTop: Spacing.sm },
});
