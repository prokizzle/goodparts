import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeContext';
import { HitTarget, hitSlopToReach, Spacing } from '../../src/design-tokens/spacing';
import { FontFamilies } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { JOB_TYPES, stagesFor } from '../../src/data/pipeline';
import { JobStateChip } from '../../src/components/JobStateChip';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { JobHero } from '../../src/components/activity/JobHero';
import { JobStatusCard } from '../../src/components/activity/JobStatusCard';
import { JobErrorPanel } from '../../src/components/activity/JobErrorPanel';
import { JobDonePanel } from '../../src/components/activity/JobDonePanel';
import { JobSpine } from '../../src/components/activity/JobSpine';
import { currentStage } from '../../src/components/activity/activityDetailUtils';
import { ActiveOpacity } from '../../src/design-tokens/interaction';

export default function ActivityDetail() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const jobs = usePipelineJobs();
  const job = jobs.find((j) => j.id === id);

  if (!job) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + Spacing.xxxl }]}>
        <View style={styles.notFoundHeader}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => router.back()}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <GoodPartsIcon name="chevronLeft" size={15} color={colors.primary} />
            <Text style={styles.backText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => router.replace('/journal')}
            style={styles.backBtn}
            hitSlop={HOME_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Go to Journal"
          >
            <Text style={styles.backText}>Home</Text>
          </TouchableOpacity>
        </View>
        <Text style={[type.headline, styles.notFoundTitle]}>Job not found</Text>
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
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: Spacing.xxxl }}
      style={{ backgroundColor: colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back to Activity"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.primary} />
          <Text style={styles.backText}>Activity</Text>
        </TouchableOpacity>
        <View style={styles.headerRight}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => router.replace('/journal')}
            style={styles.backBtn}
            hitSlop={HOME_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Go to Journal"
          >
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

// 'Home' label is ~38pt wide; height already reaches HitTarget via backBtn's minHeight.
const HOME_SLOP = hitSlopToReach(38, HitTarget);

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background, paddingHorizontal: Spacing.screenHorizontal },
    notFoundHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    notFoundTitle: { marginTop: Spacing.xl },
    notFoundSub: { marginTop: Spacing.sm, fontSize: 13, color: c.textMuted, lineHeight: 18 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.screenHorizontal,
      paddingVertical: Spacing.md,
      backgroundColor: c.background + 'DB', // ~0.86 alpha, theme-aware
    },
    backBtn: {
      paddingVertical: Spacing.xs,
      minHeight: HitTarget,
      justifyContent: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    backText: { fontFamily: FontFamilies.sansBold, fontSize: 14, color: c.primary, fontWeight: '600' },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    body: { paddingHorizontal: Spacing.screenHorizontal, paddingTop: Spacing.sm },
  });
