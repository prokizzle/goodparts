import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

interface JournalDayHeaderProps {
  title: string;
  count: number;
}

export function JournalDayHeader({ title, count }: JournalDayHeaderProps) {
  return (
    <View style={styles.dayHeader}>
      <Text style={styles.dayHeaderTitle}>{title}</Text>
      <Text style={styles.dayHeaderSub}>· {count} {count === 1 ? 'entry' : 'entries'}</Text>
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
    color: Colors.textPrimary,
  },
  dayHeaderSub: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
});
