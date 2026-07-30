import { FlatList, View } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { useJournalStore } from '../../src/store/journalStore';
import { useRecording } from '../../src/components/recording/RecordingProvider';
import { discardTranscription, retryTranscription } from '../../src/services/recording';
import { mergeForFeed } from '../../src/store/pendingTranscriptions';
import { formatRecordingDuration } from '../../src/services/recordingFlowMessages';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PermissionsGate, usePermissions } from '../../src/components/PermissionsGate';
import { InsightBriefCard, JournalDayHeader, JournalEntryCard, JournalFilterRail, JournalGreeting, JournalInFlightList, JournalTopBar, MergeCandidateBanner, PendingEntryCard, RecordHeroCard, type JournalFilter } from '../../src/components/journal';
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
  buildPromptOptions,
  filterRecordAnswerablePrompts,
} from '../../src/components/journal/promptGenerator';
import { getOnboardingProfile, type OnboardingProfile } from '../../src/services/onboardingProfile';
import type { JournalEntry } from '../../src/data/model';

export default function JournalTab() {
  const { colors } = useTheme();
  const styles = makeJournalScreenStyles(colors);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const retireServerPrompt = useJournalStore((s) => s.retireServerPrompt);
  // Optimistic pending-transcription cards. Rebuilt purely from the durable
  // transcription queue (recording.ts replays onPending on launch); never persisted.
  const pendingTranscriptions = useJournalStore((s) => s.pendingTranscriptions);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const { isPro } = useRevenueCat();
  const { allGranted } = usePermissions();
  // The single app-wide recording flow (owned by RecordingProvider) + the paywall.
  const { recording, duration, partialTranscript, error, hint, beginRecord: beginRecordCtx, showPaywall } =
    useRecording();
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
  // server prompts still lead the pager options below — so the seed self-retires.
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

  // The top-ranked server prompt (gap_fill / enrich) wins over the daily
  // reflective one. The server regenerates the set each entry, so an answered
  // prompt drops off on its own — no client answer tracking.
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  // The record card's swipeable prompt options: the record-answerable server
  // prompts (priority order) + the daily reflective fallback (GOO-316). Only
  // prompts a recording answers (reflect / gap_fill / enrich) belong on the card —
  // disambiguate (merge) and rename (GOO-296) prompts are acted on from the Parts
  // screen, so allowlist the record-answerable types.
  const promptOptions = buildPromptOptions(
    filterRecordAnswerablePrompts(serverPrompts),
    dayPrompt?.text ?? "What's asking for your attention right now?",
  );
  // Which option is selected for recording. The derived clamp keeps the first
  // render valid; the effect then writes the clamp back into state so a later
  // regrow of the pool doesn't spring the pager back to a stale index (e.g. a
  // prompt retires and the selection was past its new end, GOO-318).
  const [promptIndex, setPromptIndex] = useState(0);
  const selectedIndex = Math.min(promptIndex, promptOptions.length - 1);
  const cardPrompt = promptOptions[selectedIndex];
  useEffect(() => {
    setPromptIndex((i) => Math.min(i, promptOptions.length - 1));
  }, [promptOptions.length]);

  const listRef = useRef<FlatList<JournalEntry>>(null);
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
  // Retire the just-answered prompt when a take stops, so the card advances to a
  // fresh prompt rather than repeating the one used (GOO-318).
  useEffect(() => {
    if (!recording) {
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

  // Journal-card start: remember this take's card-display state — free vs prompted
  // (GOO-322) and the answered-prompt id (GOO-318) — then hand off to the shared
  // flow, which owns the trial gate, single-start guard, and paywall. A tap while
  // recording is a stop (promptId ignored on the toggle).
  const beginRecord = (
    promptId: string | null,
    isFree: boolean,
    onStart?: () => void,
    promptText?: string,
  ) => {
    // Set the card-display refs ONLY when a fresh start actually commits (the
    // shared flow owns the trial gate + single-start guard), so a blocked or
    // double-tap start can't corrupt them.
    if (beginRecordCtx(promptId, { onStart, promptText })) {
      recordingIsFreeRef.current = isFree;
      activePromptIdRef.current = promptId;
    }
  };
  const onRecord = () => beginRecord(null, true);
  // The record card sits above the prompt card — scroll it into view (only when recording
  // actually begins) so the take's own card is what the user is looking at, rather than
  // the prompt list they just left. Nothing streams into it: transcription runs on the
  // whole WAV after stop (see the "Transcription model" comment in
  // src/services/recording.ts), so the card shows elapsed time, not words.
  // cardPrompt.text, not a store lookup by id: the card also offers local fallback
  // prompts whose id is null, and those would echo nothing under an id-based lookup.
  const onRecordPrompt = () =>
    beginRecord(
      cardPrompt.id,
      false,
      () => listRef.current?.scrollToOffset({ offset: 0, animated: true }),
      cardPrompt.text,
    );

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
    <View style={styles.screen}>
      {/* Pinned home top bar — stays put while the feed scrolls so app nav and the
          live processing ring remain reachable (GOO-321). It owns the safe-area
          top inset, so the list below no longer adds it. */}
      <View style={[styles.fixedHeader, { paddingTop: insets.top }]}>
        <JournalTopBar
          isPro={isPro}
          activityCount={activityCount}
          inFlightCount={inFlight.length}
          failedCount={failedCount}
          onOpenPro={showPaywall}
          onOpenSettings={() => router.push('/settings')}
          onOpenActivity={() => router.push('/activity')}
        />
      </View>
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
        // flex: 1 so the list fills the space below the fixed header — without it
        // a FlatList nested in a flex column can collapse to zero height.
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ paddingTop: 10, paddingBottom: 120 }}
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
            <JournalGreeting
              todayLabel={formatTodayLabel()}
              streakDays={streakDays}
              lastEntryLabel={lastEntryLabel}
            />
            <JournalInFlightList jobs={inFlight} onOpenActivity={() => router.push('/activity')} />
            {/* Surfaces a "these parts might be the same" merge candidate here so it's
                actionable without opening Parts management (GOO-305). */}
            <MergeCandidateBanner />
            <RecordHeroCard
              recording={recording}
              durationLabel={formatRecordingDuration(duration)}
              partialTranscript={partialTranscript}
              error={error}
              hint={hint}
              promptText={cardPrompt.text}
              isServerPrompt={cardPrompt.id !== null}
              recordingIsFree={recordingIsFreeRef.current}
              promptOptions={promptOptions}
              promptIndex={selectedIndex}
              onPromptIndexChange={setPromptIndex}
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
    </View>
  );
}
