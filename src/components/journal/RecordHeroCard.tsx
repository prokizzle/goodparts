import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { SurfaceCard } from '../GoodPartsPrimitives';

interface RecordHeroCardProps {
  recording: boolean;
  transcribing: boolean;
  durationLabel: string;
  error?: string | null;
  hint?: string | null;
  onPress: () => void;
}

export function RecordHeroCard({
  recording,
  transcribing,
  durationLabel,
  error,
  hint,
  onPress,
}: RecordHeroCardProps) {
  return (
    <SurfaceCard style={styles.recordHero}>
      <View style={styles.recordWashOne} />
      <View style={styles.recordWashTwo} />
      {recording ? (
        <View style={styles.recordContent}>
          <View style={styles.recordingStateRow}>
            <View style={styles.liveDot} />
            <Text style={styles.recordingLabel}>RECORDING</Text>
          </View>
          <Text style={styles.recordTimer}>{durationLabel}</Text>
          <Text style={styles.recordSub}>Let any part speak. You can stop whenever.</Text>
          <TouchableOpacity
            onPress={onPress}
            style={[styles.recordOrb, styles.recordOrbStop]}
            activeOpacity={0.86}
            accessibilityLabel="Stop recording"
            accessibilityRole="button"
          >
            <GoodPartsIcon name="stop" size={26} color={Colors.white} />
          </TouchableOpacity>
        </View>
      ) : transcribing ? (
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
      ) : (
        <View style={styles.recordContent}>
          <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>
            What's here right now?
          </Text>
          <Text style={styles.recordTitle}>Speak freely.{'\n'}I'll listen.</Text>
          <TouchableOpacity
            onPress={onPress}
            style={styles.recordOrb}
            activeOpacity={0.86}
            accessibilityLabel="Start recording"
            accessibilityRole="button"
          >
            <GoodPartsIcon name="micFill" size={32} color={Colors.white} />
          </TouchableOpacity>
          <View style={styles.typeHint}>
            <GoodPartsIcon name="pencil" size={13} color={Colors.textSecondary} />
            <Text style={styles.typeHintText}>type support coming soon</Text>
          </View>
        </View>
      )}
      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  recordHero: {
    position: 'relative',
    overflow: 'hidden',
    marginHorizontal: 18,
    marginTop: 20,
    padding: 20,
    borderRadius: 22,
    backgroundColor: '#f9f6f0',
  },
  recordWashOne: {
    position: 'absolute',
    top: -54,
    left: -42,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: `${Colors.accent}24`,
  },
  recordWashTwo: {
    position: 'absolute',
    right: -56,
    bottom: -70,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: `${Colors.selfEnergy}20`,
  },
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
  recordOrb: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.accentDeep,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.accentDeep,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  recordOrbStop: {
    width: 78,
    height: 78,
    borderRadius: 39,
    marginTop: 18,
    backgroundColor: Colors.error,
    shadowColor: Colors.error,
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
  typeHint: {
    minHeight: 32,
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  typeHintText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.textSecondary,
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
  errorText: {
    marginTop: 12,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.error,
    textAlign: 'center',
  },
  hintText: {
    marginTop: 12,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.accentDeep,
    textAlign: 'center',
  },
});
