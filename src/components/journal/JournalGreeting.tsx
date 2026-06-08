import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface JournalGreetingProps {
  todayLabel: string;
  streakDays?: number;
  lastEntryLabel?: string;
}

function streakText(streakDays?: number, lastEntryLabel?: string): string {
  if (!streakDays || !lastEntryLabel) return 'No entries yet';
  const dayLabel = streakDays === 1 ? 'day' : 'days';
  return `${streakDays} ${dayLabel} in a row · ${lastEntryLabel}`;
}

export function JournalGreeting({ todayLabel, streakDays, lastEntryLabel }: JournalGreetingProps) {
  return (
    <View style={styles.greeting}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>{todayLabel}</Text>
      <Text style={[Typography.display, styles.greetingTitle]}>
        Hello, friend<Text style={{ color: Colors.accent }}>.</Text>
      </Text>
      <View style={styles.streakRow}>
        <GoodPartsIcon name="flame" size={13} color={Colors.accentDeep} />
        <Text style={[Typography.subheadline, { color: Colors.textSecondary }]}>
          {streakText(streakDays, lastEntryLabel)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  greeting: {
    paddingHorizontal: 22,
    paddingTop: 4,
    paddingBottom: 2,
  },
  greetingTitle: {
    fontSize: 36,
    lineHeight: 40,
    marginTop: 7,
  },
  streakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 9,
  },
});
