import { StyleSheet, Text, View } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

interface JournalDayHeaderProps {
  title: string;
  count: number;
}

export function JournalDayHeader({ title, count }: JournalDayHeaderProps) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.dayHeader}>
      <Text
        // title3, the serif floor (GOO-446): an 18pt serif sat below it (goodparts-v7i).
        style={[type.title3, styles.dayHeaderTitle, { color: colors.textPrimary }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <Text style={[type.caption, styles.dayHeaderSub, { color: colors.textSecondary }]} numberOfLines={1}>
        · {count} {count === 1 ? 'entry' : 'entries'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dayHeader: {
    paddingHorizontal: Spacing.xxl,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.sm,
  },
  dayHeaderTitle: {
    flexShrink: 1,
  },
  dayHeaderSub: {
    fontVariant: ['tabular-nums'],
  },
});
