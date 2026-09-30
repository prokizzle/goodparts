import { useCallback, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { InlineError, PressableSurface, SectionHead } from '../primitives';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { useJournalStore } from '../../store/journalStore';
import { USE_SUPABASE } from '../../supabase/config';
import { listLettersForPart, listLettersForPerson, type LetterRow } from '../../supabase/journal';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { accountDataKey, useResetOnAccountChange } from '../../hooks/useResetOnAccountChange';
import { LETTER_COPY, LETTER_LABELS } from './letterCopy';
import { entryLetterLabel, letterRowDate } from './letterLabel';
import { openableLetterRows } from './letterRows';

/** How many letters a detail screen lists: the newest few, as Recent Visits does. */
export const RECENT_LETTERS_LIMIT = 5;

const loadPartLetters = (partId: string) => listLettersForPart(partId, RECENT_LETTERS_LIMIT);
const loadPersonLetters = (personId: string) => listLettersForPerson(personId, RECENT_LETTERS_LIMIT);

type RecentLettersProps = { partId: string; personId?: never } | { personId: string; partId?: never };

/**
 * The letters to or from a part, or to a person, on its detail screen (GOO-787), newest first. Each
 * row opens the letter's entry, so only a letter the journal has loaded is listed (letterRows).
 *
 * Rows only: no count, no "showing N" (decision 018). Loading and an empty list render nothing, as
 * Recent Visits does, and "Write a letter" is the empty state; a failed load is not "none", so it
 * shows under its heading with Retry. Reloaded when the account's data may have changed (GOO-523).
 */
export function RecentLetters(props: RecentLettersProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const router = useRouter();
  const id = props.partId ?? props.personId;
  const load = props.partId !== undefined ? loadPartLetters : loadPersonLetters;
  const { view, retry } = useKeyedLoad(USE_SUPABASE ? id : undefined, load);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  const entries = useJournalStore((s) => s.entries);
  const rows = useMemo(
    () => (view.status === 'ready' ? openableLetterRows(view.value, entries) : []),
    [view, entries],
  );
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(accountKey, useCallback(() => retry(), [retry]));

  if (!USE_SUPABASE || view.status === 'loading') return null;
  if (view.status === 'error') {
    return (
      <View>
        <SectionHead title={LETTER_COPY.recentTitle} style={styles.section} />
        <InlineError message={LETTER_COPY.recentLoadError} onRetry={retry} />
      </View>
    );
  }
  if (rows.length === 0) return null;

  const rowView = (row: LetterRow) => ({
    addressee: entryLetterLabel(row.letter, parts, mentions),
    date: letterRowDate(row.createdAt),
  });

  return (
    <View>
      <SectionHead title={LETTER_COPY.recentTitle} style={styles.section} />
      <View style={styles.list}>
        {rows.map((row) => {
          const { addressee, date } = rowView(row);
          return (
            <PressableSurface
              key={row.entryId}
              elevated={false}
              onPress={() => router.push({ pathname: '/entry/[id]', params: { id: row.entryId } })}
              accessibilityLabel={LETTER_LABELS.row(addressee, date)}
              style={styles.row}
            >
              <View style={styles.rowText}>
                <Text style={[type.chipLabel, styles.date]}>{date}</Text>
                <Text style={[type.callout, styles.addressee]} numberOfLines={1}>
                  {addressee}
                </Text>
                {row.title ? (
                  <Text style={[type.callout, styles.title]} numberOfLines={1}>
                    {row.title}
                  </Text>
                ) : null}
              </View>
              <GoodPartsIcon name="chevronRight" size={14} color={colors.textMuted} />
            </PressableSurface>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // Recent Visits' section and rows, so a letter reads like the Visits beside it.
    section: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
    list: { gap: Spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.md,
      borderRadius: Radius.lg,
    },
    rowText: { flex: 1 },
    date: { fontWeight: '700', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    addressee: { marginTop: Spacing.xs, color: colors.textPrimary },
    title: { marginTop: Spacing.xs, color: colors.textSecondary },
  });
