import { StyleSheet, Text, View } from 'react-native';
import type { ThemedTypography } from '../design-tokens/typography';
import { useTheme } from '../theme/ThemeContext';
import { SurfaceCard } from './primitives';
import type { StatItem } from './collectionStats';

interface CollectionStatsCardProps {
  stats: StatItem[];
}

/** A small summary card for the Parts / Mentions tabs (GOO-309): the same
 *  value + uppercase-caption stat row the detail screens use, lifted into a
 *  design-system card. Callers render it only when the collection has data, so
 *  it never has to show an all-zero row. */
export function CollectionStatsCard({ stats }: CollectionStatsCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <SurfaceCard elevated={false} style={styles.card}>
      <View style={styles.row}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.stat}>
            <Text style={styles.value}>{stat.value}</Text>
            <Text style={styles.label}>{stat.label}</Text>
          </View>
        ))}
      </View>
    </SurfaceCard>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors'], type: ThemedTypography) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 18,
      marginBottom: 16,
      padding: 16,
      borderRadius: 14,
    },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 28 },
    stat: { gap: 2 },
    value: { fontFamily: type.title2.fontFamily, fontSize: 20, color: colors.textPrimary },
    label: { ...type.caption, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  });
