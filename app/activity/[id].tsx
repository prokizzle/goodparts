import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { JOB_TYPES, stagesFor } from '../../src/data/pipeline';
import { JobStateChip } from '../../src/components/JobStateChip';
import { JobHero } from '../../src/components/activity/JobHero';
import { JobStatusCard } from '../../src/components/activity/JobStatusCard';
import { JobErrorPanel } from '../../src/components/activity/JobErrorPanel';
import { JobDonePanel } from '../../src/components/activity/JobDonePanel';
import { JobSpine } from '../../src/components/activity/JobSpine';
import { currentStage } from '../../src/components/activity/activityDetailUtils';

export default function ActivityDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const jobs = usePipelineJobs();
  const job = jobs.find((j) => j.id === id);

  if (!job) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 60 }]}>
        <View style={styles.notFoundHeader}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Text style={styles.backText}>{'← Back'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.replace('/journal')} style={styles.backBtn}>
            <Text style={styles.backText}>Home</Text>
          </TouchableOpacity>
        </View>
        <Text style={[Typography.headline, { marginTop: 20 }]}>Job not found</Text>
        <Text style={styles.notFoundSub}>
          This entry may still be loading or has been removed.
        </Text>
      </View>
    );
  }

  const jobStages = stagesFor(job);
  const stage = currentStage(job, jobStages);
  const tInfo = JOB_TYPES[job.type];
  const isRunning = job.state === 'running';
  const isFailed = job.state === 'failed';
  const isDone = job.state === 'done';

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 50 }}
      style={{ backgroundColor: Colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>{'← Activity'}</Text>
        </TouchableOpacity>
        <View style={styles.headerRight}>
          <TouchableOpacity onPress={() => router.replace('/journal')} style={styles.backBtn}>
            <Text style={styles.backText}>Home</Text>
          </TouchableOpacity>
          <JobStateChip state={job.state} />
        </View>
      </View>

      <View style={styles.body}>
        <JobHero job={job} typeInfo={tInfo} />
        <JobStatusCard job={job} stage={stage} />
        {isFailed && <JobErrorPanel job={job} />}
        {isDone && (
          <JobDonePanel
            onView={() => router.replace({ pathname: '/entry/[id]', params: { id: job.id } })}
          />
        )}
      </View>

      <JobSpine job={job} jobStages={jobStages} isRunning={isRunning} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  notFoundHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  notFoundSub: { marginTop: 8, fontSize: 13, color: Colors.textMuted, lineHeight: 18 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: 'rgba(244,241,236,0.86)',
  },
  backBtn: { paddingVertical: 4 },
  backText: { fontSize: 14, color: Colors.primary, fontWeight: '600' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { paddingHorizontal: 20, paddingTop: 6 },
});
