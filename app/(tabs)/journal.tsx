import { ScrollView, View, StyleSheet, Modal } from 'react-native';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors, ROLES } from '../../src/design-tokens/colors';
import { ENTRIES, INSIGHTS } from '../../src/data/model';
import { useJournalStore } from '../../src/store/journalStore';
import { startRecording, stopRecording } from '../../src/services/recording';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { PaywallView } from '../../src/components/PaywallView';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineBanner } from '../../src/components/PipelineBanner';
import { ProcessingEntryCard } from '../../src/components/ProcessingEntryCard';
import { EmptyPrompt, SectionHead } from '../../src/components/GoodPartsPrimitives';
import { PermissionsGate, usePermissions } from '../../src/components/PermissionsGate';
import {
  InsightBriefCard,
  JournalDayHeader,
  JournalEntryCard,
  JournalFilter,
  JournalFilterRail,
  JournalGreeting,
  JournalTopBar,
  RecordHeroCard,
  ThreadPromptCard,
} from '../../src/components/journal';

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfLocalDay(date: Date): number {
  // UTC midnight of the local Y/M/D avoids DST drift between consecutive days.
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function calculateStreakDays(dates: Date[]): number {
  const today = startOfLocalDay(new Date());
  const yesterday = today - DAY_MS;
  const days = [...new Set(dates.map(startOfLocalDay))].sort((a, b) => b - a);
  if (days.length === 0) return 0;

  // Streak must include today or yesterday; a lone past entry is not a streak.
  if (days[0] !== today && days[0] !== yesterday) return 0;

  let streak = 1;
  for (let i = 1; i < days.length; i += 1) {
    if (days[i - 1] - days[i] !== DAY_MS) break;
    streak += 1;
  }
  return streak;
}

function formatLastEntryLabel(date?: Date): string | undefined {
  if (!date) return undefined;

  const today = startOfLocalDay(new Date());
  const entryDay = startOfLocalDay(date);
  const daysAgo = Math.max(0, Math.round((today - entryDay) / DAY_MS));

  if (daysAgo === 0) return 'last entry today';
  if (daysAgo === 1) return 'last entry yesterday';
  if (daysAgo < 7) return `last entry ${daysAgo} days ago`;
  return `last entry ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

export default function JournalTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useJournalStore();
  const { isPro } = useRevenueCat();
  const { allGranted } = usePermissions();
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [filter, setFilter] = useState<JournalFilter>('all');
  const hasLiveData = store.entries.length > 0;
  const jobs = usePipelineJobs();
  const inFlight = jobs.filter((j) => j.state === 'running' || j.state === 'queued' || j.state === 'paused');
  const failedCount = jobs.filter((j) => j.state === 'failed').length;
  const activityCount = inFlight.length + failedCount;

  const todayLabel = new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
  }).format(new Date()).replace(',', ' ·');
  const entryDates = store.entries
    .map((entry) => entry.createdAt)
    .filter((date): date is Date => date instanceof Date)
    .sort((a, b) => b.getTime() - a.getTime());
  const streakDays = calculateStreakDays(entryDates);
  const lastEntryLabel = formatLastEntryLabel(entryDates[0]);

  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const handleMic = async () => {
    if (recording) {
      setRecording(false);
      setTranscribing(true);
      const result = await stopRecording((s) => { setRecording(s.isRecording || false); setError(s.error || null); });
      setTranscribing(false);
      if (result) {
        try {
          await store.addEntry(result.transcription, result.duration);
        } catch (e: any) {
          setError(e?.message || 'Failed to save entry');
        }
      } else {
        setError('Transcription failed');
      }
    } else {
      setError(null);
      setDuration(0);
      await startRecording((s) => { setRecording(s.isRecording || false); setDuration(s.duration || 0); setError(s.error || null); });
    }
  };
  const formatDuration = (s: number) => { const m = Math.floor(s / 60); const sec = s % 60; return `${m}:${String(sec).padStart(2, '0')}`; };
  const entries = hasLiveData
    ? store.entries.map((e) => ({
        id: e.id,
        transcript: e.transcript || '',
        status: e.status || 'unknown',
        partsCount: e.partsCount || 0,
        parts: e.parts,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        analysis: e.analysis,
        analysisError: e.analysisError,
      }))
    : ENTRIES;
  const filteredEntries = filter === 'all'
    ? entries
    : entries.filter((entry) => {
        if (filter === 'processing') return entry.status !== 'enriched' && entry.status !== 'failed';
        if (filter === 'complete') return entry.status === 'enriched';
        if (filter === 'failed') return entry.status === 'failed';
        return (entry.parts || []).some((p: { roleCategory: string }) => p.roleCategory.toLowerCase() === filter);
      });
  const insight = hasLiveData && store.insights.length > 0
    ? [...store.insights].sort((a, b) => b.priority - a.priority)[0]
    : INSIGHTS[0];

  if (!allGranted) {
    return <PermissionsGate />;
  }

  return (
    <>
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }} showsVerticalScrollIndicator={false} style={{ backgroundColor: Colors.background }}>
      <View style={styles.backgroundWash} />
      <JournalTopBar
        isPro={isPro}
        activityCount={activityCount}
        inFlightCount={inFlight.length}
        failedCount={failedCount}
        onOpenPro={() => setPaywallVisible(true)}
        onOpenSettings={() => router.push('/settings')}
        onOpenActivity={() => router.push('/activity')}
      />
      <JournalGreeting
        todayLabel={todayLabel}
        streakDays={streakDays}
        lastEntryLabel={lastEntryLabel}
      />

      <PipelineBanner jobs={jobs} />

      {inFlight.length > 0 && (
        <>
          <SectionHead title="Coming in" action="Activity" onAction={() => router.push('/activity')} />
          <View style={styles.inFlightList}>
            {inFlight.map((job) => (
              <ProcessingEntryCard key={job.id} job={job} />
            ))}
          </View>
        </>
      )}

      <RecordHeroCard
        recording={recording}
        transcribing={transcribing}
        durationLabel={formatDuration(duration)}
        error={error}
        onPress={handleMic}
      />

      <SectionHead title="Today's brief" action="See all" onAction={() => router.push('/insights')} />
      <InsightBriefCard insight={insight} onPress={() => router.push('/insights')} />

      <View style={styles.threadSpacer}>
        <ThreadPromptCard onPress={handleMic} />
      </View>

      <SectionHead title="Your journal" />
      <JournalFilterRail activeFilter={filter} onChange={setFilter} />

      {filteredEntries.length === 0 ? (
        <EmptyPrompt text="Nothing here yet. Speak when you're ready." onPress={handleMic} />
      ) : (
        <>
          <JournalDayHeader
            title={
              filter === 'all' ? 'Recent' :
              filter === 'processing' ? 'Processing' :
              filter === 'complete' ? 'Complete' :
              filter === 'failed' ? 'Failed' :
              ROLES[filter]?.label ?? filter
            }
            count={filteredEntries.length}
          />
          {filteredEntries.slice(0, 5).map((entry) => (
            <JournalEntryCard key={entry.id} entry={entry} />
          ))}
        </>
      )}
      <View style={styles.bottomSpacer} />
    </ScrollView>
    <Modal visible={paywallVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setPaywallVisible(false)}>
      <PaywallView onDismiss={() => setPaywallVisible(false)} />
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backgroundWash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 330,
    backgroundColor: `${Colors.accent}14`,
  },
  inFlightList: {
    paddingHorizontal: 18,
    gap: 10,
  },
  threadSpacer: {
    marginTop: 12,
  },
  bottomSpacer: {
    height: 26,
  },
});
