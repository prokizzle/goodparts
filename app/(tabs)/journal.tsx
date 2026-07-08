import { FlatList, View, Modal } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { useJournalStore } from '../../src/store/journalStore';
import { useRecordingFlow } from '../../src/hooks/useRecordingFlow';
import { discardTranscription, retryTranscription } from '../../src/services/recording';
import { mergeForFeed } from '../../src/store/pendingTranscriptions';
import { formatRecordingDuration } from '../../src/services/recordingFlowMessages';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { PaywallView } from '../../src/components/PaywallView';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PermissionsGate, usePermissions } from '../../src/components/PermissionsGate';
import { InsightBriefCard, JournalDayHeader, JournalEntryCard, JournalFilterRail, JournalGreeting, JournalInFlightList, JournalTopBar, PendingEntryCard, RecordHeroCard, type JournalFilter } from '../../src/components/journal';
import { FeedFooter, OfflineBanner } from '../../src/components/journal/FeedStatus';
import { EmptyPrompt, SectionHead } from '../../src/components/primitives';
import { filterEntries, formatDayHeaderTitle, formatTodayLabel } from '../../src/components/journal/journalSelectors';
import { useNetworkStatus } from '../../src/hooks/useNetworkStatus';
import { makeJournalScreenStyles } from '../../src/components/journal/journalScreenStyles';
import {
  selectDisplayEntries,
  selectTopInsight,
  selectStreakDays,
  selectLastEntryLabel,
  selectPartitionedJobs,
  selectGeneratedPrompts,
} from '../../src/store/journalStoreSelectors';
import {
  pickPrompt,
  pickCardPrompt,
  filterRecordAnswerablePrompts,
} from '../../src/components/journal/promptGenerator';
import { getOnboardingProfile, type OnboardingProfile } from '../../src/services/onboardingProfile';
import { isTrialBlocked, isTrialExhaustedError } from '../../src/data/trial';
import type { JournalEntry } from '../../src/data/model';

export default function JournalTab() {
  const { colors } = useTheme();
  const styles = makeJournalScreenStyles(colors);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const addEntry = useJournalStore((s) => s.addEntry);
  const retireServerPrompt = useJournalStore((s) => s.retireServerPrompt);
  // Optimistic pending-transcription cards + their store actions. The cards are
  // rebuilt purely from the durable transcription queue (recording.ts replays
  // onPending on launch), so this array is never persisted directly.
  const pendingTranscriptions = useJournalStore((s) => s.pendingTranscriptions);
  const addPendingTranscription = useJournalStore((s) => s.addPendingTranscription);
  const failPendingTranscription = useJournalStore((s) => s.failPendingTranscription);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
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

  // Feed pagination (infinite scroll) + live network state. Filters stay
  // client-side over the loaded set; onEndReached pulls the next page when online.
  const loadMoreEntries = useJournalStore((s) => s.loadMoreEntries);
  const hasMoreEntries = useJournalStore((s) => s.hasMoreEntries);
  const isLoadingMore = useJournalStore((s) => s.isLoadingMore);
  const entriesPageError = useJournalStore((s) => s.entriesPageError);
  const online = useNetworkStatus();
  const filtered = filterEntries(entries, filter);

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
    // Only prompts a recording answers (reflect / gap_fill / enrich) belong on the
    // card. `disambiguate` (merge) and `rename` (GOO-296) prompts are acted on from
    // the Parts screen, so allowlist the record-answerable types rather than
    // denylisting one — otherwise a rename prompt would outrank + hijack the nudge.
    filterRecordAnswerablePrompts(serverPrompts),
    dayPrompt?.text ?? "What's asking for your attention right now?",
  );

  const listRef = useRef<FlatList<JournalEntry>>(null);
  // Guards the brief window between "start tapped" and `recording` flipping true,
  // so a second tap can't re-enter the start path and clobber the captured prompt
  // attribution. Cleared once the flow returns fully idle (after save, or abort).
  const startPendingRef = useRef(false);
  // Whether the in-flight take was started via "Just speak freely" (no prompt). A
  // ref, not state: it's set synchronously at record-start and read on the render
  // that `recording` flipping true already triggers — so there's no second,
  // unbatched setState racing the recording flag.
  const recordingIsFreeRef = useRef(false);
  // The server-prompt id the in-flight take is answering (null for a free take or
  // the daily fallback). Retired from the pool when the take stops so the card
  // advances to a fresh prompt instead of repeating it (GOO-318).
  const activePromptIdRef = useRef<string | null>(null);
  // Tracks the previous `recording` value so we retire the prompt only on a real
  // stop (true→false), never on a failed start where recording never flipped true.
  const wasRecordingRef = useRef(false);
  // Tracks whether THIS screen is focused. saveEntry runs on the background
  // transcription worker, which can resolve while the user is on another tab —
  // only surface the paywall (an app-level Modal) when the journal screen is
  // actually focused, so it can't pop up over an unrelated screen.
  const focusedRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      return () => {
        focusedRef.current = false;
      };
    }, []),
  );

  // Backstop: if the client trial pre-check was stale and submit_entry rejects
  // with the server trial gate, show the paywall instead of a "failed to save".
  // `promptId` now arrives from the background job (captured at record start),
  // not a save-time ref read, so it survives the decoupled transcribe→save hop.
  //
  // CRITICAL: this runs on the DECOUPLED background-save path (onTranscribed).
  // The take is already transcribed and its WAV is still on disk. If we swallowed
  // the gate rejection here (returned normally), onTranscribed would treat it as a
  // successful save, resolve the pending card, and the drain worker's SUCCESS
  // branch would delete the WAV + purge the durable queue — silently destroying an
  // unsaved recording. So show the paywall, but RE-THROW: onTranscribed then
  // rejects, the worker routes to onFailed, the WAV + queue meta are RETAINED, and
  // a 'failed' card appears so the user can subscribe and Retry the same take.
  const saveEntry = async (transcript: string, audioDuration: number, promptId: string | null) => {
    try {
      await addEntry(transcript, audioDuration, promptId);
    } catch (e) {
      // Only pop the paywall if the journal screen is focused — this runs on the
      // background worker and may fire while the user is elsewhere (the failed
      // card still carries the gate message + Retry for when they return).
      if (isTrialExhaustedError(e) && focusedRef.current) setPaywallVisible(true);
      throw e;
    }
  };

  const { isRecording: recording, duration, partialTranscript, error, hint, handleMic } =
    useRecordingFlow({
      saveEntry,
      addPendingTranscription,
      failPendingTranscription,
      resolvePendingTranscription,
    });

  // Release the start guard once capture stops — transcription is now a
  // background per-card concern, so the hero (and this guard) no longer wait on
  // it. The next entry can record the instant `recording` flips false.
  useEffect(() => {
    if (!recording) {
      startPendingRef.current = false;
      // Retire the answered prompt ONLY on a real stop (recording was active and
      // just flipped false) so the card advances to a fresh prompt rather than
      // repeating the one used (GOO-318). A failed start never flips recording
      // true — the effect still fires on `error`, but wasRecordingRef gates it out,
      // so the prompt isn't consumed (the next start overwrites the ref anyway).
      // Null id (free take / daily fallback) leaves the pool untouched.
      if (wasRecordingRef.current) {
        if (activePromptIdRef.current) retireServerPrompt(activePromptIdRef.current);
        activePromptIdRef.current = null;
      }
    }
    wasRecordingRef.current = recording;
  }, [recording, error, retireServerPrompt]);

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
  // Start (or stop) recording. On a fresh start, carry which prompt drove it
  // (null = free entry) INTO the take via handleMic → startRecording, so the
  // background job saves with the right attribution; run `onStart` (e.g. the
  // scroll) only once the start actually commits — never when the paywall blocks
  // it or a start is already in flight. A tap while recording is a stop, which
  // passes straight through (promptId ignored on the stop toggle).
  const beginRecord = (promptId: string | null, isFree: boolean, onStart?: () => void) => {
    const idle = !recording;
    if (idle) {
      if (startPendingRef.current) return; // a start is already in flight — ignore
      if (rcSettled && isTrialBlocked(trialEntriesUsed, subscribed)) {
        setPaywallVisible(true);
        return;
      }
      // Remember whether THIS take was started free ("Just speak freely") vs from
      // the prompt, so the now-recording card doesn't show a prompt a free entry
      // isn't answering (GOO-322).
      recordingIsFreeRef.current = isFree;
      activePromptIdRef.current = promptId;
      startPendingRef.current = true;
      onStart?.();
    }
    void handleMic(idle ? promptId : null);
  };
  const onRecord = () => beginRecord(null, true);
  // The record card sits above the prompt card — scroll it into view (only when
  // recording actually begins) so the user sees the live transcript.
  const onRecordPrompt = () =>
    beginRecord(cardPrompt.id, false, () => listRef.current?.scrollToOffset({ offset: 0, animated: true }));

  // Failed-card actions. Retry re-enqueues the SAME on-disk WAV (recording.ts
  // re-fires onPending → the card upserts back to 'transcribing'). Discard drops
  // the card now and deletes the WAV + purges it from the durable queue.
  const onRetryPending = (jobId: string) => {
    void retryTranscription(jobId);
  };
  const onDiscardPending = (jobId: string) => {
    resolvePendingTranscription(jobId);
    void discardTranscription(jobId);
  };

  if (!allGranted) return <PermissionsGate />;

  return (
    <>
      <FlatList
        ref={listRef}
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <JournalEntryCard
            entry={item}
            onPress={() => router.push({ pathname: '/entry/[id]', params: { id: item.id } })}
          />
        )}
        showsVerticalScrollIndicator={false}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          // Only auto-paginate the UNFILTERED feed. Filters are client-side over
          // the loaded set; under an active filter, auto-loading every page to
          // hunt for sparse matches would spam the network (and FlatList fires
          // onEndReached on a short/empty filtered list) — clearing the filter
          // resumes infinite scroll. Also paused offline / after a page error
          // (the footer Retry drives it then).
          if (filter === 'all' && online && hasMoreEntries && !isLoadingMore && !entriesPageError) {
            void loadMoreEntries();
          }
        }}
        ListHeaderComponent={
          <>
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
              durationLabel={formatRecordingDuration(duration)}
              partialTranscript={partialTranscript}
              error={error}
              hint={hint}
              promptText={cardPrompt.text}
              isServerPrompt={cardPrompt.id !== null}
              recordingIsFree={recordingIsFreeRef.current}
              onPress={onRecordPrompt}
              onRecordFree={onRecord}
            />
            {insight && (
              <>
                <SectionHead title="Today's brief" action="See all" onAction={() => router.push('/insights')} />
                <InsightBriefCard insight={insight} onPress={() => router.push('/insights')} />
              </>
            )}
            {/* Optimistic pending-transcription cards sit ABOVE the entries feed
                (deduped by jobId — the mergeForFeed rule); a card resolves to the
                real entry when its save completes. */}
            {mergeForFeed(pendingTranscriptions, []).map((item) =>
              item.kind === 'pending' ? (
                <PendingEntryCard
                  key={item.value.jobId}
                  pending={item.value}
                  onRetry={() => onRetryPending(item.value.jobId)}
                  onDiscard={() => onDiscardPending(item.value.jobId)}
                />
              ) : null,
            )}
            {!online && <OfflineBanner />}
            <SectionHead title="Your journal" />
            <JournalFilterRail activeFilter={filter} onChange={setFilter} />
            {filtered.length > 0 && (
              <JournalDayHeader title={formatDayHeaderTitle(filter)} count={filtered.length} />
            )}
          </>
        }
        ListEmptyComponent={
          entries.length === 0 ? (
            <EmptyPrompt text="Nothing here yet. Speak when you're ready." onPress={onRecord} />
          ) : (
            // Entries exist but none match the active filter — don't imply the
            // journal is empty; tapping clears the filter back to all.
            <EmptyPrompt text="No entries match this filter." onPress={() => setFilter('all')} />
          )
        }
        ListFooterComponent={
          <>
            <FeedFooter
              loading={isLoadingMore}
              error={entriesPageError}
              // Retry is a no-op while offline (infinite scroll is paused too);
              // the offline banner already explains the state.
              onRetry={() => {
                if (online) void loadMoreEntries();
              }}
            />
            <View style={styles.bottomSpacer} />
          </>
        }
      />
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
