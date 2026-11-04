import { StyleSheet, Text, View } from 'react-native';
import { JournalEntry } from '../../data/model';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface, SurfaceCard } from '../primitives';
import { entryDateLine, entryDisplayDate, entrySnippet, entryStatusHint, IMPORTED_UNDATED_LABEL } from './journalEntrySelectors';
import { isImportedEntry } from '../../data/entryProvenance';
import { ImportedTag } from '../journalImport/ImportedTag';
import { importedEntryLabel } from '../journalImport/journalImportCopy';
import { LetterTag, useLetterLabel } from '../letter/LetterTag';
import { LETTER_LABELS } from '../letter/letterCopy';

interface JournalEntryCardProps {
  entry: JournalEntry;
  onPress?: () => void;
}

export function JournalEntryCard({ entry, onPress }: JournalEntryCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // An import is dated by when it was written, and marked apart from lived entries (GOO-784).
  const imported = isImportedEntry(entry);
  const fmt = entryDisplayDate(entry);
  // No status pill on the feed card (GOO-310) — status filtering moved to the
  // Activity view. Only a still-processing or failed entry gets a quiet inline
  // hint; a completed entry (the common case) shows nothing.
  const hint = entryStatusHint(entry.status);
  // errorText, not error: `error` is the fill colour and fails AA as copy.
  const hintColor = hint?.tone === 'error' ? colors.errorText : colors.textMuted;
  // An unsent letter says who it is to (GOO-787), on the card and in its spoken name.
  const letterLabel = useLetterLabel(entry.letter);
  const body = (
    <>
      <View style={styles.entryMetaRow}>
        <Text style={styles.entryMeta} numberOfLines={1}>
          {entryDateLine(fmt, true)}
        </Text>
        {hint && (
          <Text style={[styles.statusHint, { color: hintColor }]} numberOfLines={1}>
            {hint.label}
          </Text>
        )}
        {onPress && <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />}
      </View>
      {letterLabel ? <LetterTag label={letterLabel} style={styles.letterTag} /> : null}
      {imported ? <ImportedTag style={styles.letterTag} /> : null}
      {entry.title ? (
        <Text style={styles.entryTitle} numberOfLines={1}>
          {entry.title}
        </Text>
      ) : null}
      <Text
        style={entry.title ? styles.entrySnippetSecondary : styles.entrySnippet}
        numberOfLines={entry.title ? 2 : 3}
      >
        {entrySnippet(entry)}
      </Text>
    </>
  );

  const name = letterLabel
    ? LETTER_LABELS.card(letterLabel, fmt.date)
    : imported
      ? importedEntryLabel(entry.title, fmt.date === IMPORTED_UNDATED_LABEL ? null : fmt.date)
      : entry.title
        ? `${entry.title}, journal entry from ${fmt.date}`
        : `Journal entry from ${fmt.date}`;
  // The label replaces the card's children, so the visible status hint rides in it; otherwise
  // VoiceOver never says an entry failed (goodparts-rmr).
  const accessibilityLabel = hint ? `${name}. ${hint.label}` : name;

  if (!onPress) {
    return (
      <SurfaceCard elevated={false} style={styles.entryCard}>
        {body}
      </SurfaceCard>
    );
  }

  return (
    <PressableSurface
      onPress={onPress}
      elevated={false}
      style={styles.entryCard}
      accessibilityLabel={accessibilityLabel}
    >
      {body}
    </PressableSurface>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors'], type: ReturnType<typeof useTheme>['type']) =>
  StyleSheet.create({
    entryCard: {
      marginHorizontal: Spacing.xl,
      marginBottom: Spacing.md,
      padding: Spacing.lg,
      borderRadius: Radius.lg,
    },
    entryMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.md,
    },
    entryMeta: {
      ...type.chipLabel,
      flex: 1,
      fontWeight: '700',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    statusHint: {
      // GOO-502: italic dropped with the family fix — no DM Sans italic face is
      // loaded, so iOS synthesized an oblique while Android (with the explicit
      // family) would render upright anyway. Bold-only reads the same on both.
      ...type.chipLabel,
    },
    letterTag: { marginTop: Spacing.sm },
    entryTitle: {
      ...type.headline,
      marginTop: Spacing.sm,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    entrySnippet: {
      ...type.subheadline,
      marginTop: Spacing.sm,
      color: colors.textPrimary,
    },
    entrySnippetSecondary: {
      ...type.footnote,
      marginTop: Spacing.xs,
      color: colors.textSecondary,
    },
  });
