import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { APP_STANCE_NOTE } from '../../data/appStance';
import type { PartStance } from '../../data/partStances';
import { VISIT_NOTE_MAX, type VisitDraft } from './visitDraft';
import { VisitStancePicker } from './VisitStancePicker';
import { VISIT_COPY } from './visitCopy';

/** Tall enough for a few lines, so the field reads as room to write rather than a search box. */
const NOTE_MIN_HEIGHT = 112;

interface VisitInputsProps {
  draft: VisitDraft;
  /** Read-only once a save has gone out: the sent payload is frozen (visitDraft.ts). */
  locked: boolean;
  onStance: (stance: PartStance) => void;
  onNote: (note: string) => void;
}

/**
 * A Visit's two answers (GOO-609), both optional: one word for how the user is meeting the part,
 * and a note in their own words. The server requires neither, so an empty Visit saves too.
 */
export function VisitInputs({ draft, locked, onStance, onNote }: VisitInputsProps) {
  const { colors, type } = useTheme();
  return (
    <View>
      <Text style={[type.headline, styles.heading]}>{VISIT_COPY.stanceHeading}</Text>
      <Text style={[type.footnote, styles.hint, { color: colors.textSecondary }]}>{VISIT_COPY.stanceHint}</Text>
      <VisitStancePicker value={draft.stance} locked={locked} onTap={onStance} />
      {/* Hidden from the screen reader, which hears the field's own label instead of both. */}
      <Text
        style={[type.headline, styles.heading]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {VISIT_COPY.noteLabel}
      </Text>
      <TextInput
        value={draft.note}
        onChangeText={onNote}
        editable={!locked}
        multiline
        maxLength={VISIT_NOTE_MAX}
        textAlignVertical="top"
        placeholder={VISIT_COPY.notePlaceholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={VISIT_COPY.noteLabel}
        accessibilityState={{ disabled: locked }}
        style={[
          type.body,
          styles.note,
          { color: colors.textPrimary, borderColor: colors.hairline, backgroundColor: colors.surfaceCard },
          locked && styles.locked,
        ]}
      />
      <Text style={[type.caption, styles.stanceNote, { color: colors.textMuted }]}>{APP_STANCE_NOTE}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: Spacing.xxl },
  hint: { marginTop: Spacing.xs, marginBottom: Spacing.md },
  note: {
    marginTop: Spacing.md,
    minHeight: NOTE_MIN_HEIGHT,
    padding: Spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
  },
  locked: { opacity: 0.6 },
  stanceNote: { marginTop: Spacing.lg },
});
