import { StyleSheet, Text, View } from 'react-native';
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
      >
        {title}
      </Text>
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
    fontSize: 18,
    lineHeight: 22,
  },
  dayHeaderSub: {
    fontSize: 12,
  },
});
