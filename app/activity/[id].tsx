import { useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { useJournalStore } from '../../src/store/journalStore';
import {
  JOB_TYPES,
  JobType,
  PipelineJob,
  PipelineStage,
  StageStatus,
  agoText,
  elapsedText,
  jobProgress,
  stageStatusFor,
  stagesFor,
} from '../../src/data/pipeline';
import { StageGlyph } from '../../src/components/StageGlyph';
import { JobStateChip } from '../../src/components/JobStateChip';

const TYPE_ICONS: Record<JobType, string> = {
  entry: '·',
  digest: '▦',
  insights: '★',
  refinement: '⨁',
  longitudinal: '◎',
  reanalysis: '↻',
};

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
  const stage = jobStages[Math.min(Math.max(job.stageIndex, 0), jobStages.length - 1)] ?? jobStages[0];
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
        {isDone && <JobDonePanel onView={() => router.replace('/')} />}
      </View>

      <JobSpine job={job} jobStages={jobStages} isRunning={isRunning} />
    </ScrollView>
  );
}

function JobHero({ job, typeInfo }: { job: PipelineJob; typeInfo: { label: string; tone: string } }) {
  return (
    <View style={styles.heroRow}>
      <JobTypeBadge type={job.type} tone={typeInfo.tone} size={48} />
      <View style={{ flex: 1 }}>
        <Text style={[Typography.sectionEyebrow, { textTransform: 'none', letterSpacing: 0.3 }]}>
          {typeInfo.label}
        </Text>
        <Text style={styles.heroTitle}>{job.title}</Text>
      </View>
    </View>
  );
}

function JobStatusCard({ job, stage }: { job: PipelineJob; stage: PipelineStage }) {
  const isRunning = job.state === 'running';
  const isFailed = job.state === 'failed';
  const isDone = job.state === 'done';
  const tone = isFailed ? Colors.error : isDone ? Colors.success : isRunning ? stage.tone : '#8a9385';

  const headStatus = isFailed
    ? "Couldn't finish"
    : isDone
      ? 'Tended'
      : job.state === 'paused'
        ? 'Paused'
        : job.state === 'queued'
          ? 'Waiting'
          : stage.gentle;

  const clampedSubIndex = Math.min(Math.max(job.subIndex, 0), Math.max(stage.sub.length - 1, 0));
  const headSub = isFailed
    ? `Stopped at "${job.failedStage ?? stage.gentle}"`
    : isDone
      ? job.finishedAt
        ? `Finished ${agoText(job.finishedAt)}`
        : 'Complete'
      : job.state === 'queued'
        ? 'In line'
        : stage.sub[clampedSubIndex] ?? '';

  return (
    <View style={styles.statusCard}>
      <View style={styles.statusRow}>
        {isRunning ? (
          <StageGlyph stage={stage} status="active" size={42} />
        ) : (
          <View style={[styles.statusIcon, { backgroundColor: `${tone}1c`, borderColor: `${tone}55`, borderWidth: 1 }]}>
            <Text style={{ fontSize: 20, color: tone, fontWeight: '800' }}>
              {isFailed ? '!' : isDone ? '✓' : '◌'}
            </Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={styles.statusHeadline}>{headStatus}</Text>
            {isRunning && (
              <Text style={styles.statusPct}>{Math.round(jobProgress(job) * 100)}%</Text>
            )}
          </View>
          <Text style={styles.statusSub}>{headSub}</Text>
        </View>
        {isRunning && job.startedAt && (
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.elapsedLabel}>elapsed</Text>
            <Text style={styles.elapsedValue}>{elapsedText(job.startedAt)}</Text>
          </View>
        )}
      </View>
      {(isRunning || job.state === 'queued' || job.state === 'paused') && (
        <View style={styles.overallTrack}>
          <View
            style={[
              styles.overallFill,
              { width: `${Math.round(jobProgress(job) * 100)}%` as `${number}%`, backgroundColor: tone },
            ]}
          />
        </View>
      )}
    </View>
  );
}

function JobErrorPanel({ job }: { job: PipelineJob }) {
  const retryEntry = useJournalStore((s) => s.retryEntry);
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryEntry(job.id);
    } catch (err) {
      Sentry.captureException(err, {
        tags: {
          module: 'entry',
          phase: 'retry',
          operation: 'entry_detail_retry',
          flow: 'entryDetail',
        },
      });
      Alert.alert('Retry failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <View style={styles.errorCard}>
      <Text style={styles.errorText}>{job.error ?? 'Processing did not complete.'}</Text>
      <TouchableOpacity
        onPress={handleRetry}
        disabled={retrying}
        style={[styles.retryBtn, retrying && { opacity: 0.6 }]}
        activeOpacity={0.85}
      >
        <Text style={styles.retryText}>{retrying ? 'Retrying…' : '↻ Try again'}</Text>
      </TouchableOpacity>
    </View>
  );
}

function JobDonePanel({ onView }: { onView: () => void }) {
  return (
    <View style={styles.doneCard}>
      <Text style={styles.doneText}>
        Everything settled. Your entry is ready, with what came up gathered alongside it.
      </Text>
      <TouchableOpacity onPress={onView} style={styles.viewEntryBtn} activeOpacity={0.85}>
        <Text style={styles.viewEntryText}>View the entry</Text>
      </TouchableOpacity>
    </View>
  );
}

function JobSpine({
  job,
  jobStages,
  isRunning,
}: {
  job: PipelineJob;
  jobStages: readonly PipelineStage[];
  isRunning: boolean;
}) {
  return (
    <View style={styles.spineSection}>
      <Text style={styles.spineLabel}>The journey of this entry</Text>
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

function SpineRow({
  stage,
  status,
  isLast,
  job,
  isRunning,
  stageBelowIsDone,
}: {
  stage: PipelineStage;
  status: StageStatus;
  isLast: boolean;
  job: PipelineJob;
  isRunning: boolean;
  stageBelowIsDone: boolean;
}) {
  const glyphStatus: StageStatus = status === 'active' && !isRunning ? 'upcoming' : status;
  return (
    <View>
      <View style={styles.spineRow}>
        <View style={styles.spineGlyphCol}>
          {status === 'failed' ? (
            <View style={[styles.failedCircle, { borderColor: Colors.error }]}>
              <Text style={{ color: Colors.error, fontWeight: '800', fontSize: 16 }}>!</Text>
            </View>
          ) : (
            <StageGlyph stage={stage} status={glyphStatus} size={38} />
          )}
        </View>
        <View style={{ flex: 1, paddingBottom: isLast ? 6 : 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={[styles.stageName, status === 'upcoming' && styles.stageNameGhost]}>
              {stage.gentle}
            </Text>
            {status === 'active' && isRunning && <Text style={styles.spinner}>◌</Text>}
          </View>
          {status === 'active' && isRunning && <SubSteps stage={stage} job={job} />}
          {status === 'failed' && (
            <Text style={styles.failedNote}>This step didn't complete. Everything before it is saved.</Text>
          )}
        </View>
      </View>
      {!isLast && (
        <View style={[styles.connector, { marginLeft: 18, height: 38 }]}>
          <View
            style={[
              styles.connectorFill,
              { height: `${stageBelowIsDone ? 100 : 0}%` as `${number}%`, backgroundColor: stage.tone },
            ]}
          />
        </View>
      )}
    </View>
  );
}

function SubSteps({ stage, job }: { stage: PipelineStage; job: PipelineJob }) {
  const clampedActive = Math.min(Math.max(job.subIndex, 0), Math.max(stage.sub.length - 1, 0));
  return (
    <View style={styles.subSteps}>
      {stage.sub.map((sub, si) => {
        const subDone = si < clampedActive;
        const subActive = si === clampedActive;
        return (
          <View key={sub} style={[styles.subStep, si > clampedActive && { opacity: 0.4 }]}>
            <Text style={[styles.subDot, { color: subActive ? stage.tone : Colors.textMuted }]}>
              {subDone ? '✓' : '·'}
            </Text>
            <Text style={[styles.subText, subActive && { fontWeight: '600', color: Colors.textPrimary }]}>
              {sub}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function JobTypeBadge({ type, tone, size = 40 }: { type: JobType; tone: string; size?: number }) {
  return (
    <View style={[styles.typeBadge, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: `${tone}18` }]}>
      <Text style={[styles.typeIcon, { fontSize: size * 0.44, color: tone }]}>{TYPE_ICONS[type]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  notFoundHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  notFoundSub: { marginTop: 8, fontSize: 13, color: Colors.textMuted, lineHeight: 18 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 12,
    backgroundColor: 'rgba(244,241,236,0.86)',
  },
  backBtn: { paddingVertical: 4 },
  backText: { fontSize: 14, color: Colors.primary, fontWeight: '600' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { paddingHorizontal: 20, paddingTop: 6 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 14 },
  heroTitle: { fontFamily: Typography.title2.fontFamily, fontSize: 22, color: Colors.textPrimary, lineHeight: 26, marginTop: 3 },
  statusCard: {
    borderRadius: 16, padding: 16, backgroundColor: Colors.surfaceCard,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 16, elevation: 3,
    borderWidth: 0.5, borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  statusHeadline: { fontFamily: Typography.title2.fontFamily, fontSize: 19, color: Colors.textPrimary, lineHeight: 22 },
  statusPct: { fontSize: 12.5, color: Colors.textMuted, fontWeight: '600' },
  statusSub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 2 },
  elapsedLabel: { fontSize: 11, color: Colors.textMuted, fontWeight: '500' },
  elapsedValue: { fontSize: 13, color: Colors.textPrimary, fontWeight: '600' },
  overallTrack: {
    height: 5, borderRadius: 3, marginTop: 13,
    backgroundColor: 'rgba(46,59,42,0.07)', overflow: 'hidden',
  },
  overallFill: { height: 5, borderRadius: 3 },
  errorCard: {
    marginTop: 12, borderRadius: 16, padding: 16,
    backgroundColor: 'rgba(196,91,74,0.08)', borderWidth: 1, borderColor: 'rgba(196,91,74,0.22)',
  },
  errorText: { fontSize: 13.5, lineHeight: 20, color: '#9a3f31' },
  retryBtn: {
    marginTop: 13, height: 44, borderRadius: 12, backgroundColor: Colors.error,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: Colors.error, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 10,
  },
  retryText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  doneCard: {
    marginTop: 12, borderRadius: 16, padding: 16,
    backgroundColor: 'rgba(92,138,84,0.09)', borderWidth: 1, borderColor: 'rgba(92,138,84,0.20)',
  },
  doneText: { fontSize: 13.5, lineHeight: 20, color: Colors.textPrimary },
  viewEntryBtn: {
    marginTop: 13, height: 44, borderRadius: 12, backgroundColor: Colors.accent,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: Colors.accent, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 10,
  },
  viewEntryText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  spineSection: { padding: 20, paddingTop: 22 },
  spineLabel: { ...Typography.sectionEyebrow, textTransform: 'none', letterSpacing: 0.3, marginBottom: 14 },
  spine: { position: 'relative' },
  spineRow: { flexDirection: 'row', gap: 14 },
  spineGlyphCol: { flexShrink: 0 },
  failedCircle: {
    width: 38, height: 38, borderRadius: 19, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  stageName: { fontWeight: '600', fontSize: 15.5, color: Colors.textPrimary },
  stageNameGhost: { color: 'rgba(46,59,42,0.40)' },
  spinner: { fontSize: 14, color: Colors.accent, fontWeight: '800' },
  subSteps: { marginTop: 7, gap: 4 },
  subStep: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  subDot: { width: 13, textAlign: 'center', fontWeight: '800', fontSize: 12 },
  subText: { fontSize: 12.5, color: Colors.textSecondary, lineHeight: 18 },
  failedNote: { marginTop: 6, fontSize: 12.5, color: '#a8493b', lineHeight: 18 },
  connector: { width: 2, backgroundColor: 'rgba(46,59,42,0.08)', borderRadius: 2, overflow: 'hidden' },
  connectorFill: { width: 2, borderRadius: 2 },
  typeBadge: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(196,149,106,0.26)' },
  typeIcon: { fontWeight: '800' },
});
