import { Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { PipelineJob, PipelineStage } from '../../data/pipeline';
import { Constellation } from '../Constellation';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { progressPercent, segmentTone } from './pipelineBannerUtils';
import { SweepShimmer } from './SweepShimmer';
import { styles } from './PipelineBannerActive.styles';

interface Props {
  jobs: PipelineJob[];
  running: PipelineJob[];
  runningStages: PipelineStage[];
  headline: string;
  sub: string;
  onPress: () => void;
}

export function PipelineBannerActive({ jobs, running, runningStages, headline, sub, onPress }: Props) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.bannerWrap} activeOpacity={0.9}>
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
            {running.map((j, i) => (
              <View key={j.id} style={styles.trackSegment}>
                <View
                  style={[styles.trackFill, {
                    width: `${progressPercent(j)}%` as `${number}%`,
                    backgroundColor: segmentTone(runningStages[i], Colors.accent),
                  }]}
                />
              </View>
            ))}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}
