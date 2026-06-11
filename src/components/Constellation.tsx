import { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { PipelineJob, stagesFor } from '../data/pipeline';
import { ConstellationBreatheSoft } from './constellation/ConstellationBreatheSoft';
import { ConstellationDot } from './constellation/ConstellationDot';

const MAX_DOTS = 5;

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
      <ConstellationBreatheSoft size={size} reduceMotion={reduceMotion} />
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

const styles = StyleSheet.create({
  constellation: { position: 'relative', flexShrink: 0 },
});
