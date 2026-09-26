import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { InlineError, SectionHead } from '../primitives';
import { useJournalStore } from '../../store/journalStore';
import { listSelfFindingVisits, type SelfFindingVisitList } from '../../supabase/journal';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { accountDataKey, useResetOnAccountChange } from '../../hooks/useResetOnAccountChange';
import { RECENT_SELF_FINDING_LIMIT, selfFindingRowView } from './selfFindingRows';
import { SELF_FINDING_COPY } from './selfFindingCopy';

const RECENT_KEY = 'self-finding';
const loadRecent = (): Promise<SelfFindingVisitList> => listSelfFindingVisits(RECENT_SELF_FINDING_LIMIT);

/**
 * The last few practices (GOO-706): a date and the word each closed with. Rows only: no count, no
 * total, no streak (decision 018). Loading and an empty list render nothing, so a first practice
 * opens on its question; a failed load is not "none", so it says so with Retry. A server whose
 * list_visits cannot filter by kind yet renders nothing too: a hidden list, never a wrong one.
 *
 * Mounted only on Supabase: the screen shows its unavailable notice otherwise.
 */
export function SelfFindingRecent() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { view, retry } = useKeyedLoad(RECENT_KEY, loadRecent);
  // A merge claim moves rows in under the same uid (GOO-523): reload.
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(accountKey, useCallback(() => retry(), [retry]));

  if (view.status === 'loading') return null;
  if (view.status === 'error') {
    return (
      <View>
        <SectionHead title={SELF_FINDING_COPY.recentTitle} style={styles.section} />
        <InlineError message={SELF_FINDING_COPY.recentLoadError} onRetry={retry} />
      </View>
    );
  }
  if (view.value.status === 'unavailable' || view.value.rows.length === 0) return null;
  return (
    <View>
      <SectionHead title={SELF_FINDING_COPY.recentTitle} style={styles.section} />
      <View style={styles.list}>
        {view.value.rows.map((row) => {
          const practice = selfFindingRowView(row);
          return (
            // Not pressable: there is no practice detail. One element, so its label reads the word.
            <View key={practice.key} accessible accessibilityLabel={practice.accessibilityLabel} style={styles.row}>
              <Text style={[type.chipLabel, styles.date]}>{practice.dateLabel}</Text>
              {practice.word ? (
                <View style={styles.word}>
                  <Text style={[type.chipLabel, styles.wordText]}>{practice.word}</Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    section: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
    list: { gap: Spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.xs },
    date: { fontWeight: '700', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    // One tone for all three words: a colour per word would read as a scale.
    word: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radius.pill,
      backgroundColor: colors.surface,
    },
    wordText: { color: colors.textPrimary },
  });
