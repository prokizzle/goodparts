import { View, StyleSheet } from 'react-native';
import { PipelineJob } from '../../data/pipeline';
import { SectionHead } from '../primitives';
import { ProcessingEntryCard } from '../ProcessingEntryCard';

interface JournalInFlightListProps {
  jobs: PipelineJob[];
  onOpenActivity: () => void;
}

export function JournalInFlightList({ jobs, onOpenActivity }: JournalInFlightListProps) {
  if (jobs.length === 0) return null;
  return (
    <>
      <SectionHead title="Coming in" action="Activity" onAction={onOpenActivity} />
      <View style={styles.list}>
        {jobs.map((job) => (
          <ProcessingEntryCard key={job.id} job={job} />
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: 18,
    gap: 10,
  },
});
