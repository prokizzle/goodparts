import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineJob, stagesFor, JOB_TYPES, isSameLocalDay } from '../../src/data/pipeline';
import { JobStateChip } from '../../src/components/JobStateChip';

const GROUPS = [
  { key: 'running', label: 'Working now', filter: (j: PipelineJob) => j.state === 'running' },
  { key: 'waiting', label: 'Waiting', filter: (j: PipelineJob) => j.state === 'queued' || j.state === 'paused' },
  { key: 'failed', label: 'Needs you', filter: (j: PipelineJob) => j.state === 'failed' },
  {
    key: 'done',
    label: 'Done today',
    filter: (j: PipelineJob) =>
      j.state === 'done' && j.finishedAt !== undefined && isSameLocalDay(j.finishedAt),
  },
];

function rowSub(job: PipelineJob): string {
  if (job.state === 'running') {
    const stages = stagesFor(job);
    const stage = stages[Math.min(Math.max(job.stageIndex, 0), stages.length - 1)] ?? stages[0];
    return `${stage.gentle}...`;
  }
  if (job.state === 'queued') return 'In line';
  if (job.state === 'paused') return 'Waiting for Wi-Fi';
  if (job.state === 'failed') return job.error ?? 'Needs you';
  return 'Complete';
}

export default function QueueScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const jobs = usePipelineJobs();
  const hasAny = GROUPS.some((group) => jobs.some(group.filter));

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 50 }}
      style={{ backgroundColor: Colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.headerButton}>
          <Text style={styles.headerButtonText}>{'← Back'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.replace('/journal')} style={styles.headerButton}>
          <Text style={styles.headerButtonText}>Home</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.titleSection}>
        <Text style={Typography.sectionEyebrow}>Background activity</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 6 }]}>What's tending</Text>
      </View>

      {!hasAny && (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>All settled</Text>
          <Text style={styles.emptyBody}>Nothing is being processed and no entries have completed today.</Text>
        </View>
      )}

      {GROUPS.map((group) => {
        const rows = jobs.filter(group.filter);
        if (rows.length === 0) return null;
        return (
          <View key={group.key} style={{ marginBottom: 6 }}>
            <View style={styles.sectionHead}>
              <Text style={Typography.sectionEyebrow}>{group.label}</Text>
            </View>
            <View style={styles.list}>
              {rows.map((job) => (
                <TouchableOpacity
                  key={job.id}
                  onPress={() => router.push({ pathname: '/activity/[id]', params: { id: job.id } })}
                  style={styles.row}
                  activeOpacity={0.7}
                >
                  <View style={styles.rowContent}>
                    <View style={[styles.typeIndicator, { backgroundColor: JOB_TYPES[job.type].tone }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{job.title}</Text>
                      <Text style={styles.rowSub} numberOfLines={1}>{rowSub(job)}</Text>
                    </View>
                    <JobStateChip state={job.state} compact />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  headerButton: { paddingVertical: 4, minWidth: 52 },
  headerButtonText: { fontSize: 14, color: Colors.primary, fontWeight: '600' },
  titleSection: { paddingHorizontal: 24, paddingBottom: 14 },
  sectionHead: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 10 },
  list: { paddingHorizontal: 18, gap: 9 },
  row: {
    padding: 14, borderRadius: 14, backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5, borderColor: Colors.hairline,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2,
  },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  typeIndicator: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  rowTitle: { fontSize: 14.5, fontWeight: '600', color: Colors.textPrimary },
  rowSub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 2 },
  emptyState: {
    marginHorizontal: 24, marginTop: 16, marginBottom: 20,
    padding: 20, borderRadius: 16,
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5, borderColor: Colors.hairline,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: Colors.textPrimary, marginBottom: 6 },
  emptyBody: { fontSize: 13.5, color: Colors.textSecondary, textAlign: 'center', lineHeight: 19 },
});
