import { useEffect, useRef } from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { FontFamilies, Tracking } from '../design-tokens/typography';
import { useTheme } from '../theme/ThemeContext';
import { useReduceMotionLive } from '../hooks/useReduceMotionLive';
import { Motion } from '../design-tokens/motion';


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
  // GOO-443: this was the one looping animation with no Reduce Motion guard —
  // and it runs during processing, exactly when the user is waiting and
  // looking at it. Gate on `=== false`: while null (check pending) the ring
  // stays static, so a Reduce Motion user never sees a brief pulse.
  const reduceMotion = useReduceMotionLive();
  useEffect(() => {
    if (job.state !== 'running' || reduceMotion !== false) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, { toValue: 1.4, duration: Motion.pulse, useNativeDriver: true }),
        Animated.timing(pulseScale, { toValue: 1, duration: Motion.pulse, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      // Live toggle mid-pulse: leave the ring at rest, not mid-scale.
      pulseScale.setValue(1);
    };
  }, [job.state, reduceMotion, pulseScale]);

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
  label: { fontFamily: FontFamilies.sansBold, fontSize: 12.5, fontWeight: '600', letterSpacing: Tracking.label },
  pct: { fontFamily: FontFamilies.sans, fontSize: 11.5, fontWeight: '500' },
});
