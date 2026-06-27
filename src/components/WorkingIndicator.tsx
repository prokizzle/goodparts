import { useEffect, useRef } from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { useTheme } from '../theme/ThemeContext';

const PULSE_HALF_CYCLE_MS = 1000;

interface Props {
  job: PipelineJob;
  tone: string;
}

export function WorkingIndicator({ job, tone }: Props) {
  const { colors } = useTheme();
  const jobStages = stagesFor(job);
  const stage = jobStages[Math.min(Math.max(job.stageIndex, 0), jobStages.length - 1)] ?? jobStages[0];
  const label = (() => {
    if (job.state === 'failed') return job.failedStage ? `Couldn't finish - ${job.failedStage}` : 'Needs you';
    if (job.state === 'paused') return 'Paused - waiting for Wi-Fi';
    if (job.state === 'queued') return 'Waiting in line';
    return stage.gentle + '...';
  })();

  const pulseScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (job.state !== 'running') return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, { toValue: 1.4, duration: PULSE_HALF_CYCLE_MS, useNativeDriver: true }),
        Animated.timing(pulseScale, { toValue: 1, duration: PULSE_HALF_CYCLE_MS, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [job.state, pulseScale]);

  return (
    <View style={styles.row}>
      {job.state === 'running' && (
        <Animated.View style={[styles.pulseRing, {
          borderColor: tone,
          transform: [{ scale: pulseScale }],
        }]} />
      )}
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <Text style={[styles.label, { color: tone }]}>{label}</Text>
      {job.state === 'running' && (
        <Text style={[styles.pct, { color: colors.textMuted }]}>· {Math.round(jobProgress(job) * 100)}%</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pulseRing: {
    position: 'absolute', left: -4, top: -4,
    width: 16, height: 16, borderRadius: 8, borderWidth: 1.5,
  },
  label: { fontSize: 12.5, fontWeight: '600', letterSpacing: 0.5 },
  pct: { fontSize: 11.5, fontWeight: '500' },
});
