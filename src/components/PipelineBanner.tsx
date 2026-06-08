import { useEffect, useRef, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { useRouter } from 'expo-router';
import { PipelineJob, bannerCopy, jobProgress, stagesFor } from '../data/pipeline';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import { Constellation } from './Constellation';
import { GoodPartsIcon } from './GoodPartsIcon';

interface Props {
  jobs: PipelineJob[];
}

const SWEEP_DURATION_MS = 3000;

export function PipelineBanner({ jobs }: Props) {
  const router = useRouter();
  const running = useMemo(() => jobs.filter((j) => j.state === 'running'), [jobs]);
  const waiting = useMemo(
    () => jobs.filter((j) => j.state === 'queued' || j.state === 'paused'),
    [jobs]
  );
  const failed = useMemo(() => jobs.filter((j) => j.state === 'failed'), [jobs]);

  const runningStages = useMemo(
    () =>
      running.map((j) => {
        const stages = stagesFor(j);
        return stages[Math.min(Math.max(j.stageIndex, 0), stages.length - 1)] ?? stages[0];
      }),
    [running]
  );

  const { headline, sub } = useMemo(
    () =>
      bannerCopy({
        runningCount: running.length,
        waitingCount: waiting.length,
        failedCount: failed.length,
        runningStages,
      }),
    [running.length, waiting.length, failed.length, runningStages]
  );

  const isIdle = running.length === 0 && waiting.length === 0 && failed.length === 0;

  const handleOpen = () => router.push('/activity');

  if (isIdle) {
    return (
      <TouchableOpacity onPress={handleOpen} style={styles.idleRow} activeOpacity={0.7}>
        <View style={styles.idleCard}>
          <View style={styles.checkCircle}>
            <GoodPartsIcon name="check" size={18} color={Colors.success} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.idleTitle}>All settled</Text>
            <Text style={styles.idleSub}>Nothing is processing right now</Text>
          </View>
          <GoodPartsIcon name="chevronRight" size={18} color={Colors.textMuted} />
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity onPress={handleOpen} style={styles.bannerWrap} activeOpacity={0.9}>
      <View style={styles.banner}>
        {running.length > 0 && <SweepShimmer />}
        <View style={styles.bannerRow}>
          <Constellation jobs={jobs} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>In the background</Text>
            <Text style={styles.headline}>{headline}</Text>
            <Text style={styles.sub} numberOfLines={1}>{sub}</Text>
          </View>
          <GoodPartsIcon name="chevronRight" size={18} color={Colors.textMuted} />
        </View>
        {running.length > 0 && (
          <View style={styles.aggregateTrack}>
            {running.map((j, i) => {
              const stage = runningStages[i];
              return (
                <View key={j.id} style={styles.trackSegment}>
                  <View
                    style={[
                      styles.trackFill,
                      {
                        width: `${Math.round(jobProgress(j) * 100)}%` as `${number}%`,
                        backgroundColor: stage?.tone ?? Colors.accent,
                      },
                    ]}
                  />
                </View>
              );
            })}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

function SweepShimmer() {
  const translateX = useRef(new Animated.Value(-1)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(translateX, {
        toValue: 2,
        duration: SWEEP_DURATION_MS,
        useNativeDriver: true,
      })
    );
    anim.start();
    return () => anim.stop();
  }, [translateX]);
  return (
    <Animated.View
      style={[
        styles.sweep,
        {
          transform: [
            {
              translateX: translateX.interpolate({
                inputRange: [-1, 2],
                outputRange: [-400, 400],
              }),
            },
          ],
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  idleRow: { paddingHorizontal: 18, marginTop: 18 },
  idleCard: {
    flexDirection: 'row', alignItems: 'center', gap: 13,
    padding: 16, borderRadius: 16, backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5, borderColor: Colors.hairline,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 2,
  },
  checkCircle: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(92,138,84,0.14)',
    alignItems: 'center', justifyContent: 'center',
  },
  idleTitle: { fontFamily: Typography.title2.fontFamily, fontSize: 17, color: Colors.textPrimary, lineHeight: 22 },
  idleSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  bannerWrap: { paddingHorizontal: 18, marginTop: 18 },
  banner: {
    position: 'relative', overflow: 'hidden', borderRadius: 22,
    backgroundColor: Colors.surfaceCard,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 28, elevation: 4,
    padding: 18,
    borderWidth: 0.5, borderColor: 'rgba(196,149,106,0.15)',
  },
  sweep: {
    position: 'absolute', top: 0, bottom: 0, left: 0,
    width: 120,
    backgroundColor: 'rgba(196,149,106,0.12)',
  },
  bannerRow: { position: 'relative', flexDirection: 'row', alignItems: 'center', gap: 15 },
  eyebrow: { fontSize: 11, fontWeight: '600', color: Colors.textMuted, letterSpacing: 0.5 },
  headline: { fontFamily: Typography.title2.fontFamily, fontSize: 21, color: Colors.textPrimary, lineHeight: 24, marginTop: 4 },
  sub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 3 },
  aggregateTrack: { flexDirection: 'row', gap: 5, marginTop: 14 },
  trackSegment: {
    flex: 1, height: 4, borderRadius: 2,
    backgroundColor: 'rgba(46,59,42,0.08)', overflow: 'hidden',
  },
  trackFill: { position: 'absolute', top: 0, left: 0, bottom: 0, borderRadius: 2 },
});
