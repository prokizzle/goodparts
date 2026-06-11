import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../../design-tokens/colors';
import { Typography } from '../../../design-tokens/typography';
import { GoodPartsIcon } from '../../GoodPartsIcon';

interface RecordHeroRecordingProps {
  durationLabel: string;
  onPress: () => void;
}

export function RecordHeroRecording({ durationLabel, onPress }: RecordHeroRecordingProps) {
  return (
    <View style={styles.recordContent}>
      <View style={styles.recordingStateRow}>
        <View style={styles.liveDot} />
        <Text style={styles.recordingLabel}>RECORDING</Text>
      </View>
      <Text style={styles.recordTimer}>{durationLabel}</Text>
      <Text style={styles.recordSub}>Let any part speak. You can stop whenever.</Text>
      <TouchableOpacity
        onPress={onPress}
        style={styles.recordOrbStop}
        activeOpacity={0.86}
        accessibilityLabel="Stop recording"
        accessibilityRole="button"
      >
        <GoodPartsIcon name="stop" size={26} color={Colors.white} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  recordContent: {
    alignItems: 'center',
  },
  recordingStateRow: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.error,
  },
  recordingLabel: {
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.error,
    letterSpacing: 1.2,
  },
  recordTimer: {
    fontFamily: Typography.display.fontFamily,
    fontSize: 38,
    lineHeight: 44,
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  recordSub: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 8,
  },
  recordOrbStop: {
    width: 78,
    height: 78,
    borderRadius: 39,
    marginTop: 18,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.error,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
});
