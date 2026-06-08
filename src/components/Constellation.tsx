import React, { useEffect, useMemo, useRef } from 'react';
import { View, Animated, StyleSheet } from 'react-native';
import { PipelineJob, stagesFor } from '../data/pipeline';

const MAX_DOTS = 5;
const BREATHE_HALF_CYCLE_MS = 2000;
const DOT_BASE_HALF_CYCLE_MS = 800;
const DOT_STAGGER_MS = 400;

interface Props {
  jobs: PipelineJob[];
  size?: number;
  reduceMotion?: boolean;
}

export function Constellation({ jobs, size = 56, reduceMotion = false }: Props) {
  const running = useMemo(() => jobs.filter((j) => j.state === 'running'), [jobs]);
  if (running.length === 0) return null;

  const dotCount = Math.min(running.length, MAX_DOTS);

  return (
    <View style={[styles.constellation, { width: size, height: size }]}>
      <BreatheSoft size={size} reduceMotion={reduceMotion} />
      {running.slice(0, MAX_DOTS).map((job, i) => {
        const jobStages = stagesFor(job);
        const stage = jobStages[Math.min(Math.max(job.stageIndex, 0), jobStages.length - 1)] ?? jobStages[0];
        return (
          <ConstellationDot
            key={job.id}
            index={i}
            total={dotCount}
            colour={stage.tone}
            size={size}
            reduceMotion={reduceMotion}
          />
        );
      })}
    </View>
  );
}

function BreatheSoft({ size, reduceMotion }: { size: number; reduceMotion: boolean }) {
  const opacity = useRef(new Animated.Value(0.25)).current;
  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(0.25);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.4, duration: BREATHE_HALF_CYCLE_MS, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.25, duration: BREATHE_HALF_CYCLE_MS, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      opacity.setValue(0.25);
    };
  }, [reduceMotion, opacity]);

  return (
    <Animated.View
      style={[
        styles.breatheSoft,
        { width: size, height: size, borderRadius: size / 2, opacity },
      ]}
    />
  );
}

const ConstellationDot = React.memo(function ConstellationDot({ index, total, colour, size, reduceMotion }: {
  index: number; total: number; colour: string; size: number; reduceMotion: boolean;
}) {
  const radius = total === 1 ? 0 : size * 0.28;
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const x = size / 2 + Math.cos(angle) * radius - 5;
  const y = size / 2 + Math.sin(angle) * radius - 5;

  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) {
      scale.setValue(1);
      return;
    }
    const halfCycle = DOT_BASE_HALF_CYCLE_MS + index * DOT_STAGGER_MS;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.3, duration: halfCycle, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: halfCycle, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      scale.setValue(1);
    };
  }, [reduceMotion, index, scale]);

  return (
    <Animated.View
      style={[
        styles.dot,
        {
          left: x, top: y,
          backgroundColor: colour,
          transform: [{ scale }],
          shadowColor: colour,
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.13,
          shadowRadius: 3,
        },
      ]}
    />
  );
});

const styles = StyleSheet.create({
  constellation: { position: 'relative', flexShrink: 0 },
  breatheSoft: {
    position: 'absolute',
    backgroundColor: 'rgba(196,149,106,0.25)',
  },
  dot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
