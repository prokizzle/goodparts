import { View, Text, StyleSheet } from 'react-native';
import { PipelineJob, PipelineStage, stageStatusFor } from '../../data/pipeline';
import { useTheme } from '../../theme/ThemeContext';
import { SpineRow } from './jobSpine/SpineRow';

interface JobSpineProps {
  job: PipelineJob;
  jobStages: readonly PipelineStage[];
  isRunning: boolean;
}

export function JobSpine({ job, jobStages, isRunning }: JobSpineProps) {
  const { type } = useTheme();
  return (
    <View style={styles.spineSection}>
      <Text style={[type.sectionEyebrow, styles.spineLabel]}>The journey of this entry</Text>
      <View style={styles.spine}>
        {jobStages.map((st, i) => (
          <SpineRow
            key={st.key}
            stage={st}
            isLast={i === jobStages.length - 1}
            status={stageStatusFor(job, i)}
            job={job}
            isRunning={isRunning}
            stageBelowIsDone={i < job.stageIndex}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  spineSection: { padding: 20, paddingTop: 22 },
  spineLabel: {
    textTransform: 'none',
    letterSpacing: 0.3,
    marginBottom: 14,
  },
  spine: { position: 'relative' },
});
