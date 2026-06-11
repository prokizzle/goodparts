import { ScrollView, View, Modal } from 'react-native';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { ENTRIES, INSIGHTS } from '../../src/data/model';
import { useJournalStore } from '../../src/store/journalStore';
import { useRecordingFlow } from '../../src/hooks/useRecordingFlow';
import { formatRecordingDuration } from '../../src/services/recordingFlowMessages';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { PaywallView } from '../../src/components/PaywallView';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineBanner } from '../../src/components/PipelineBanner';
import { PermissionsGate, usePermissions } from '../../src/components/PermissionsGate';
import { InsightBriefCard, JournalEntriesSection, JournalGreeting, JournalInFlightList, JournalTopBar, RecordHeroCard, ThreadPromptCard, type JournalFilter } from '../../src/components/journal';
import { SectionHead } from '../../src/components/primitives';
import { calculateStreakDays, formatLastEntryLabel, formatTodayLabel, mapEntriesForDisplay, partitionJobs, pickInsight } from '../../src/components/journal/journalSelectors';
import { journalScreenStyles as styles } from '../../src/components/journal/journalScreenStyles';

export default function JournalTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useJournalStore();
  const { isPro } = useRevenueCat();
  const { allGranted } = usePermissions();
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [filter, setFilter] = useState<JournalFilter>('all');

  const jobs = usePipelineJobs();
  const { inFlight, failedCount, activityCount } = partitionJobs(jobs);

  const hasLiveData = store.entries.length > 0;
  const entryDates = store.entries
    .map((e) => e.createdAt)
    .filter((d): d is Date => d instanceof Date)
    .sort((a, b) => b.getTime() - a.getTime());

  const { isRecording: recording, isTranscribing: transcribing, duration, error, hint, handleMic } =
    useRecordingFlow({ saveEntry: store.addEntry });

  const entries = mapEntriesForDisplay(store.entries, ENTRIES);
  const insight = pickInsight(store.insights, INSIGHTS, hasLiveData);
  if (!allGranted) return <PermissionsGate />;

  return (
    <>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        style={{ backgroundColor: Colors.background }}
      >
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
          todayLabel={formatTodayLabel()}
          streakDays={calculateStreakDays(entryDates)}
          lastEntryLabel={formatLastEntryLabel(entryDates[0])}
        />
        <PipelineBanner jobs={jobs} />
        <JournalInFlightList jobs={inFlight} onOpenActivity={() => router.push('/activity')} />
        <RecordHeroCard
          recording={recording}
          transcribing={transcribing}
          durationLabel={formatRecordingDuration(duration)}
          error={error}
          hint={hint}
          onPress={handleMic}
        />
        {insight && (
          <>
            <SectionHead title="Today's brief" action="See all" onAction={() => router.push('/insights')} />
            <InsightBriefCard insight={insight} onPress={() => router.push('/insights')} />
          </>
        )}
        <View style={styles.threadSpacer}>
          <ThreadPromptCard onPress={handleMic} />
        </View>
        <JournalEntriesSection
          entries={entries}
          filter={filter}
          onFilterChange={setFilter}
          onEmptyPress={handleMic}
        />
        <View style={styles.bottomSpacer} />
      </ScrollView>
      <Modal
        visible={paywallVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setPaywallVisible(false)}
      >
        <PaywallView onDismiss={() => setPaywallVisible(false)} />
      </Modal>
    </>
  );
}
