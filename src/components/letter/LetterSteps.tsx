import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import {
  MAX_ADDRESSEE_NAME_CHARS,
  UNSENT_LETTER_ADDRESSEE_KINDS,
  type UnsentLetterAddresseeKind,
} from '../../services/unsentLetterAddressee';
import { LETTER_COPY, LETTER_KIND_LABELS } from './letterCopy';
import { isPartKind, type LetterDraft } from './letterDraft';
import type { LetterRoster } from './letterRoster';
import { LetterChoiceGroup } from './LetterChoiceGroup';
import { LetterPill } from './LetterPill';

const KIND_CHOICES = UNSENT_LETTER_ADDRESSEE_KINDS.map((kind) => ({ key: kind, label: LETTER_KIND_LABELS[kind] }));

/** The first step (GOO-787): who the letter is to, as one of five kinds. */
export function LetterKindStep({
  kind,
  onPick,
}: {
  kind: UnsentLetterAddresseeKind | null;
  onPick: (kind: UnsentLetterAddresseeKind) => void;
}) {
  const { colors, type } = useTheme();
  return (
    <View>
      <Text style={[type.microWide, styles.eyebrow, { color: colors.textSecondary }]}>{LETTER_COPY.eyebrow}</Text>
      <Text style={[type.title2, styles.heading]} accessibilityRole="header">
        {LETTER_COPY.kindHeading}
      </Text>
      <Text style={[type.body, styles.intro, { color: colors.textSecondary }]}>{LETTER_COPY.intro}</Text>
      <LetterChoiceGroup
        label={LETTER_COPY.kindHeading}
        choices={KIND_CHOICES}
        value={kind}
        locked={false}
        hint={LETTER_COPY.kindHint}
        onPick={(key) => onPick(key as UnsentLetterAddresseeKind)}
      />
    </View>
  );
}

interface LetterAddresseeStepProps {
  draft: LetterDraft;
  roster: LetterRoster;
  canContinue: boolean;
  onPart: (partId: string) => void;
  onPerson: (personId: string) => void;
  onPersonName: (name: string) => void;
  onContinue: () => void;
  onChange: () => void;
}

/**
 * The second step (GOO-787): the part, from the user's own roster only, or the person, from the
 * roster or by a typed name. A letter to oneself never reaches this step.
 */
export function LetterAddresseeStep({
  draft,
  roster,
  canContinue,
  onPart,
  onPerson,
  onPersonName,
  onContinue,
  onChange,
}: LetterAddresseeStepProps) {
  const { colors, type } = useTheme();
  const part = isPartKind(draft.kind);
  const heading = draft.kind === 'from_part' ? LETTER_COPY.fromPartHeading : part ? LETTER_COPY.partHeading : LETTER_COPY.personHeading;
  const options = part ? roster.parts : roster.people;
  return (
    <View>
      <ChangeLink onPress={onChange} />
      <Text style={[type.title2, styles.heading]} accessibilityRole="header">
        {heading}
      </Text>
      {options.length > 0 ? (
        <LetterChoiceGroup
          label={heading}
          choices={options.map((o) => ({ key: o.id, label: o.name }))}
          value={part ? draft.partId : draft.personId}
          locked={false}
          onPick={part ? onPart : onPerson}
        />
      ) : part ? (
        <Text style={[type.body, styles.intro, { color: colors.textSecondary }]}>{LETTER_COPY.partsEmpty}</Text>
      ) : null}
      {part ? null : (
        <>
          {/* Hidden from the screen reader, which hears the field's own label instead of both. */}
          <Text
            style={[type.headline, styles.fieldLabel]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {LETTER_COPY.personNameLabel}
          </Text>
          <TextInput
            value={draft.personName}
            onChangeText={onPersonName}
            maxLength={MAX_ADDRESSEE_NAME_CHARS}
            placeholder={LETTER_COPY.personNamePlaceholder}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={LETTER_COPY.personNameLabel}
            autoCapitalize="words"
            style={[
              type.body,
              styles.nameField,
              { color: colors.textPrimary, borderColor: colors.hairline, backgroundColor: colors.surfaceCard },
            ]}
          />
        </>
      )}
      <LetterPill label={LETTER_COPY.continue} onPress={onContinue} disabled={!canContinue} />
    </View>
  );
}

/** Back to choosing who the letter is to. */
export function ChangeLink({ onPress }: { onPress: () => void }) {
  const { colors, type } = useTheme();
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={LETTER_COPY.changeHint}
      style={styles.change}
    >
      <Text style={[type.subheadline, styles.changeText, { color: colors.accentText }]}>{LETTER_COPY.change}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  eyebrow: { marginTop: Spacing.md },
  heading: { marginTop: Spacing.md },
  intro: { marginTop: Spacing.sm },
  fieldLabel: { marginTop: Spacing.xl },
  nameField: {
    marginTop: Spacing.sm,
    minHeight: HitTarget,
    paddingHorizontal: Spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
  },
  change: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start' },
  // A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
  changeText: { fontFamily: FontFamilies.sansBold, fontWeight: '600' },
});
