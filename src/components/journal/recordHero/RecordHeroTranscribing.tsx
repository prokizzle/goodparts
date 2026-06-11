import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../../design-tokens/colors';
import { Typography } from '../../../design-tokens/typography';

export function RecordHeroTranscribing() {
  return (
    <View style={styles.recordContent}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>Listening back</Text>
      <Text style={styles.recordTitle}>Transcribing your entry</Text>
      <Text style={styles.recordSub}>A few moments while the words settle.</Text>
      <View style={styles.transcribingPips}>
        {[0, 1, 2].map((pip) => (
          <View key={pip} style={[styles.transcribingPip, { opacity: 0.35 + pip * 0.25 }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  recordContent: {
    alignItems: 'center',
  },
  recordTitle: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 23,
    lineHeight: 28,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 18,
  },
  recordSub: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 8,
  },
  transcribingPips: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 4,
  },
  transcribingPip: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.accent,
  },
});
