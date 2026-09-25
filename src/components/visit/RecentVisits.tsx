import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing, HitTarget } from '../../design-tokens/spacing';
import { InlineError, SectionHead } from '../primitives';
import { useJournalStore } from '../../store/journalStore';
import { USE_SUPABASE } from '../../supabase/config';
import { listPartVisits, type PartVisitRow } from '../../supabase/journal';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { accountDataKey, useResetOnAccountChange } from '../../hooks/useResetOnAccountChange';
import { RECENT_VISITS_LIMIT, visitRowView, withSavedVisit } from './visitRows';
import { subscribeVisitSaved } from './visitSaved';
import { VISIT_COPY } from './visitCopy';
import { CrisisResourcesCard } from '../journal/CrisisResourcesCard';

const loadRecentVisits = (partId: string): Promise<PartVisitRow[]> => listPartVisits(partId, RECENT_VISITS_LIMIT);

/**
 * The part's recent Visits on part detail (GOO-609), newest first, between the stats and the
 * quotes.
 *
 * Rows only: no count, no "showing N", no summary (GOO-377, decision 018). Loading and an empty
 * list render nothing, as the stance chips shipped per row rather than as a section that would
 * stand empty on every part (app/part/[id].tsx); the Visit button is the empty state. A failed
 * load is not "none", so it shows under its heading with Retry.
 *
 * A Visit saved on the Visit screen arrives through visitSaved and is merged in, rather than
 * reloaded, so the section never blinks back to loading. The server's list replaces the merge on
 * the next load.
 */
export function RecentVisits({ partId }: { partId: string }) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { view, retry } = useKeyedLoad(USE_SUPABASE ? partId : undefined, loadRecentVisits);
  const [saved, setSaved] = useState<readonly PartVisitRow[]>([]);

  // Every saved Visit is kept, and only this part's are shown, so a part id that changes under the
  // mounted section never shows another part's Visit.
  useEffect(() => subscribeVisitSaved((row) => setSaved((rows) => [...rows, row])), []);

  // A switch brings another account's Visits, and a merge claim moves rows in under the same
  // uid (GOO-523): reload, and drop what was merged in for the account before.
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(
    accountKey,
    useCallback(() => {
      setSaved([]);
      retry();
    }, [retry]),
  );

  if (!USE_SUPABASE || view.status === 'loading') return null;
  if (view.status === 'error') {
    return (
      <View>
        <SectionHead title={VISIT_COPY.recentTitle} style={styles.section} />
        <InlineError message={VISIT_COPY.recentLoadError} onRetry={retry} />
      </View>
    );
  }
  const rows = saved
    .filter((row) => row.partId === partId)
    .reduce<PartVisitRow[]>((list, row) => withSavedVisit(list, row), view.value);
  if (rows.length === 0) return null;

  return (
    <View>
      <SectionHead title={VISIT_COPY.recentTitle} style={styles.section} />
      <View style={styles.list}>
        {rows.map((row) => {
          const visit = visitRowView(row);
          return (
            // Not pressable: there is no Visit detail in v1. One element, so its label reads
            // the chip and the note, which would otherwise never be announced.
            <View key={visit.key} accessible accessibilityLabel={visit.accessibilityLabel} style={styles.row}>
              <Text style={[type.chipLabel, styles.date]}>{visit.dateLabel}</Text>
              {visit.promptTitle ? <Text style={[type.callout, styles.prompt]}>{visit.promptTitle}</Text> : null}
              {visit.stanceLabel ? (
                <View style={styles.stance}>
                  <Text style={[type.chipLabel, styles.stanceText]}>{visit.stanceLabel}</Text>
                </View>
              ) : null}
              {visit.note ? (
                <Text style={[type.callout, styles.note]} numberOfLines={2}>{`“${visit.note}”`}</Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {/* One card for the notes shown here, as the entry screen shows one for its texts
          (GOO-760). Keyed by part: part detail re-renders for the next part rather than
          remounting, and a failed-open message must not carry over to it. */}
      <CrisisResourcesCard key={partId} texts={rows.map((row) => row.note)} />
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // The part screen's section, row, date, quote and stance styles, so a Visit reads like the
    // quotes beside it. Sizes come from the themed type variants, so they follow the in-app text
    // size; these keep only the colour and the face.
    section: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
    list: { gap: Spacing.sm },
    row: {
      padding: Spacing.md,
      borderRadius: Radius.lg,
      minHeight: HitTarget,
      justifyContent: 'center',
      borderWidth: 0.5,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    date: { fontWeight: '700', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    prompt: { marginTop: Spacing.xs, color: colors.textPrimary },
    note: { marginTop: Spacing.sm, fontStyle: 'italic', color: colors.textSecondary },
    // One tone for all five stances: a colour ramp would read as a scale (GOO-377).
    stance: {
      alignSelf: 'flex-start',
      marginTop: Spacing.sm,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radius.pill,
      backgroundColor: colors.surface,
    },
    stanceText: { color: colors.textPrimary },
  });
