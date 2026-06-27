import { StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

interface JournalDayHeaderProps {
  title: string;
  count: number;
}

export function JournalDayHeader({ title, count }: JournalDayHeaderProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.dayHeader}>
      <Text style={[styles.dayHeaderTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.dayHeaderSub, { color: colors.textSecondary }]}>· {count} {count === 1 ? 'entry' : 'entries'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dayHeader: {
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  dayHeaderTitle: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 18,
    lineHeight: 22,
  },
  dayHeaderSub: {
    fontSize: 12,
  },
});
