import { ScrollView, View, Modal } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { useJournalStore } from '../../src/store/journalStore';
import { useRecordingFlow } from '../../src/hooks/useRecordingFlow';
import { formatRecordingDuration } from '../../src/services/recordingFlowMessages';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { PaywallView } from '../../src/components/PaywallView';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PermissionsGate, usePermissions } from '../../src/components/PermissionsGate';
import { InsightBriefCard, JournalEntriesSection, JournalGreeting, JournalInFlightList, JournalTopBar, RecordHeroCard, type JournalFilter } from '../../src/components/journal';
import { SectionHead } from '../../src/components/primitives';
import { formatTodayLabel } from '../../src/components/journal/journalSelectors';
import { makeJournalScreenStyles } from '../../src/components/journal/journalScreenStyles';
import {
  selectDisplayEntries,
  selectTopInsight,
  selectStreakDays,
  selectLastEntryLabel,
  selectPartitionedJobs,
  selectGeneratedPrompts,
} from '../../src/store/journalStoreSelectors';
import { pickPrompt, pickCardPrompt } from '../../src/components/journal/promptGenerator';
import { getOnboardingProfile, type OnboardingProfile } from '../../src/services/onboardingProfile';
import { isTrialBlocked, isTrialExhaustedError } from '../../src/data/trial';

export default function JournalTab() {
  const { colors } = useTheme();
  const styles = makeJournalScreenStyles(colors);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const addEntry = useJournalStore((s) => s.addEntry);
  const { isPro, isReady: rcReady, error: rcError } = useRevenueCat();
  const { allGranted } = usePermissions();
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [filter, setFilter] = useState<JournalFilter>('all');

  const jobs = usePipelineJobs();
  const { inFlight, failedCount, activityCount } = selectPartitionedJobs(jobs);

  const entries = useJournalStore(selectDisplayEntries);
  const insight = useJournalStore(selectTopInsight);
  const streakDays = useJournalStore(selectStreakDays);
  const lastEntryLabel = useJournalStore(selectLastEntryLabel);

  // Onboarding answers (archetype + focus) captured before any entry exists. They
  // seed the daily fallback prompt so a brand-new user gets something personalized;
  // generatePrompts ignores the seed as soon as a real part/mention lands, and
  // serverPrompts still win in pickCardPrompt below — so the seed self-retires.
  const [onboardingSeed, setOnboardingSeed] = useState<OnboardingProfile | null>(null);
  useEffect(() => {
    let active = true;
    getOnboardingProfile()
      .then((p) => { if (active) setOnboardingSeed(p); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // A prompt drawn from the user's own parts + people (or the onboarding seed when
  // none exist yet), rotating once per day. Offset by the local timezone so the day
  // boundary is local midnight, not UTC.
  const prompts = useJournalStore((s) => selectGeneratedPrompts(s, onboardingSeed));
  const localDay = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000);
  const dayPrompt = pickPrompt(prompts, localDay);

  const trialEntriesUsed = useJournalStore((s) => s.trialEntriesUsed);
  const subscriptionStatus = useJournalStore((s) => s.subscriptionStatus);

  // The top-ranked server prompt (gap_fill / enrich) wins over the daily
  // reflective one. The server regenerates the set each entry, so an answered
  // prompt drops off on its own — no client answer tracking.
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const cardPrompt = pickCardPrompt(
    serverPrompts,
    dayPrompt?.text ?? "What's asking for your attention right now?",
  );

  // The prompt id captured when recording started from the prompt card (null for
  // a free entry). A ref, not state, so it survives across the async record→stop
  // cycle without re-rendering. Attached to the entry on save, then cleared.
  const activePromptIdRef = useRef<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  // Guards the brief window between "start tapped" and `recording` flipping true,
  // so a second tap can't re-enter the start path and clobber the captured prompt
  // attribution. Cleared once the flow returns fully idle (after save, or abort).
  const startPendingRef = useRef(false);

  // Backstop: if the client trial pre-check was stale and submit_entry rejects
  // with the server trial gate, show the paywall instead of a "failed to save".
  const saveEntry = async (transcript: string, audioDuration?: number) => {
    const promptId = activePromptIdRef.current;
    activePromptIdRef.current = null;
    try {
      await addEntry(transcript, audioDuration, promptId);
    } catch (e) {
      if (isTrialExhaustedError(e)) {
        setPaywallVisible(true);
        return;
      }
      throw e;
    }
  };

  const { isRecording: recording, isTranscribing: transcribing, duration, partialTranscript, error, hint, handleMic } =
    useRecordingFlow({ saveEntry });

  // Release the start guard once recording fully settles (saved, or a start that
  // never took — e.g. an error before it began), so the next entry can record.
  useEffect(() => {
    if (!recording && !transcribing) startPendingRef.current = false;
  }, [recording, transcribing, error]);

  // Subscribed = RevenueCat entitlement OR the server's subscription status
  // (the latter covers the window where isPro is still false mid-bootstrap).
  const subscribed = isPro || subscriptionStatus === 'active' || subscriptionStatus === 'inGracePeriod';
  // Only trust the gate once RevenueCat has settled (ready, no bootstrap error);
  // otherwise fail open — server-side submit_entry + the saveEntry backstop still
  // enforce, so we never block a real subscriber during boot.
  const rcSettled = rcReady && !rcError;

  // Gate at the START of a recording: show the paywall instead of letting a
  // trial-exhausted user speak + transcribe only to be rejected by submit_entry.
  // (Stopping an in-flight recording always passes through.)
  // Start (or stop) recording. On a fresh start, remember which prompt drove it
  // (null = free entry) so saveEntry can attach it, and run `onStart` (e.g. the
  // scroll) only once the start actually commits — never when the paywall blocks
  // it or a start is already in flight. A tap while recording/transcribing is a
  // stop, which passes straight through and leaves the captured promptId intact.
  const beginRecord = (promptId: string | null, onStart?: () => void) => {
    const idle = !recording && !transcribing;
    if (idle) {
      if (startPendingRef.current) return; // a start is already in flight — ignore
      if (rcSettled && isTrialBlocked(trialEntriesUsed, subscribed)) {
        setPaywallVisible(true);
        return;
      }
      startPendingRef.current = true;
      activePromptIdRef.current = promptId;
      onStart?.();
    }
    void handleMic();
  };
  const onRecord = () => beginRecord(null);
  // The record card sits above the prompt card — scroll it into view (only when
  // recording actually begins) so the user sees the live transcript.
  const onRecordPrompt = () =>
    beginRecord(cardPrompt.id, () => scrollRef.current?.scrollTo({ y: 0, animated: true }));

  if (!allGranted) return <PermissionsGate />;

  return (
    <>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        style={{ backgroundColor: colors.background }}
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
          streakDays={streakDays}
          lastEntryLabel={lastEntryLabel}
        />
        <JournalInFlightList jobs={inFlight} onOpenActivity={() => router.push('/activity')} />
        <RecordHeroCard
          recording={recording}
          transcribing={transcribing}
          durationLabel={formatRecordingDuration(duration)}
          partialTranscript={partialTranscript}
          error={error}
          hint={hint}
          promptText={cardPrompt.text}
          isServerPrompt={cardPrompt.id !== null}
          onPress={onRecordPrompt}
          onRecordFree={onRecord}
        />
        {insight && (
          <>
            <SectionHead title="Today's brief" action="See all" onAction={() => router.push('/insights')} />
            <InsightBriefCard insight={insight} onPress={() => router.push('/insights')} />
          </>
        )}
        <JournalEntriesSection
          entries={entries}
          filter={filter}
          onFilterChange={setFilter}
          onEmptyPress={onRecord}
          onOpenEntry={(entryId) => router.push({ pathname: '/entry/[id]', params: { id: entryId } })}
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
