import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { SectionHead } from '../primitives';
import { partMonthSummary, PART_MONTH_SUMMARY_COPY, type StanceAppearance } from './partMonthSummary';

/**
 * "How this part has been" on part detail (GOO-603): two rows, earlier and lately. It is built
 * from the appearances the screen has already loaded, so it adds no read. Below the gate it
 * renders nothing at all: no title, no empty state.
 */
export function PartHowItHasBeen({ appearances, cap }: { appearances: readonly StanceAppearance[]; cap: number }) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const summary = useMemo(() => partMonthSummary(appearances, cap), [appearances, cap]);
  if (!summary) return null;

  return (
    <View>
      <SectionHead title={PART_MONTH_SUMMARY_COPY.title} style={styles.section} />
      <View style={styles.list}>
        {[summary.earlier, summary.lately].map((row) => (
          // One element per row, so a screen reader reads the period and its stances together.
          <View key={row.label} accessible accessibilityLabel={`${row.label}: ${row.stances}`} style={styles.row}>
            <Text style={[type.chipLabel, styles.period]}>{row.label}</Text>
            <Text style={[type.callout, styles.stances]}>{row.stances}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // RecentVisits' section and row, so the card reads like the Visits and quotes below it.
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
    period: { fontWeight: '700', color: colors.textMuted },
    stances: { marginTop: Spacing.xs, color: colors.textPrimary },
  });
