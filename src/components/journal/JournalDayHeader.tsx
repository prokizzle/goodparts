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
        style={[
          styles.dayHeaderTitle,
          { fontFamily: type.title2.fontFamily, color: colors.textPrimary },
        ]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <Text style={[styles.dayHeaderSub, { color: colors.textSecondary }]} numberOfLines={1}>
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
    fontSize: 18,
    lineHeight: 22,
    flexShrink: 1,
  },
  dayHeaderSub: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
});
