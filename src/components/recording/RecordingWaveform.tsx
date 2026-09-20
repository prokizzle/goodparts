import { useEffect, useState, type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';
import { liveRecordingLevel, type RecordingLevel } from '../../services/recordingLevel';
import { useTheme } from '../../theme/ThemeContext';

const EMPTY_LEVELS: readonly number[] = Array(24).fill(0);

/** Recent mic amplitude, sampled locally so the provider and feed do not animate. */
export function RecordingWaveform({ audioLevel }: { audioLevel: RefObject<RecordingLevel | null> }) {
  const { colors, type } = useTheme();
  const reduceMotion = useReduceMotionLive();
  const [levels, setLevels] = useState(EMPTY_LEVELS);
  const moving = reduceMotion === false;

  useEffect(() => {
    const timer = setInterval(() => {
      const level = liveRecordingLevel(audioLevel.current, Date.now());
      setLevels((previous) => [...previous.slice(1), level]);
    }, moving ? 100 : 1000);
    return () => clearInterval(timer);
  }, [audioLevel, moving]);

  const level = levels[levels.length - 1];
  return (
    <View style={styles.container} pointerEvents="none">
      {moving ? (
        <View
          style={styles.bars}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Microphone input level"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(level * 100) }}
        >
          {levels.map((value, index) => (
            <View
              key={index}
              style={[styles.bar, { backgroundColor: colors.primary, transform: [{ scaleY: Math.max(1 / 16, value) }] }]}
            />
          ))}
        </View>
      ) : (
        <Text style={type.footnote}>
          {level > 0 ? 'Microphone input: sound detected' : 'Microphone input: quiet'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: Spacing.xxxl,
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  bars: {
    height: Spacing.xxxl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  bar: {
    flex: 1,
    height: Spacing.xxxl,
    borderRadius: Radius.pill,
  },
});
