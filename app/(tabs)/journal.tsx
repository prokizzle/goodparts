import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useEffect, useRef, useState } from 'react';
import { useRouter, useIsFocused } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { useJournalStore } from '../../src/store/journalStore';
import { firstCompletionHandoff } from '../../src/components/journal/firstCompletionHandoff';
import { hasSeenFirstCompletion, markFirstCompletionSeen } from '../../src/services/firstCompletionSeen';
import { useRecording } from '../../src/components/recording/RecordingProvider';
import { formatRecordingDuration } from '../../src/services/recordingFlowMessages';
import { usePipelineJobsContext } from '../../src/components/navigation/PipelineJobsProvider';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { pendingCounts } from '../../src/components/navigation/peekSurfaceState';
import { usePermissions } from '../../src/hooks/usePermissions';
import { InsightBriefCard, JournalDayHeader, JournalFeedRow, JournalFilterRail, JournalGreeting, MergeCandidateBanner, RecordHeroCard, type JournalFilter } from '../../src/components/journal';
import { buildJournalFeed, type JournalFeedItem } from '../../src/components/journal/journalFeedItems';
import { FeedFooter, OfflineBanner } from '../../src/components/journal/FeedStatus';
import { EmptyPrompt, InlineError, SectionHead, SkeletonRows, confirmDestructive } from '../../src/components/primitives';
import { HitTarget, Spacing } from '../../src/design-tokens/spacing';
import { filterEntries, formatDayHeaderTitle, formatTodayLabel, journalEmptyPrompt } from '../../src/components/journal/journalSelectors';
import { useNetworkStatus } from '../../src/hooks/useNetworkStatus';
import { makeJournalScreenStyles } from '../../src/components/journal/journalScreenStyles';
import {
  selectDisplayEntries,
  selectTopInsight,
  selectLastEntryLabel,
  selectPartitionedJobs,
  selectGeneratedPrompts,
} from '../../src/store/journalStoreSelectors';
import {
  pickPrompt,
  buildPromptOptions,
  filterRecordAnswerablePrompts,
  type PromptOption,
} from '../../src/components/journal/promptGenerator';
import { firstSessionPrompt } from '../../src/components/journal/firstSessionPrompt';
import { getOnboardingProfile, type OnboardingProfile } from '../../src/services/onboardingProfile';
import type { JournalEntry } from '../../src/data/model';
import { onboardingSeedFor } from '../../src/store/onboardingSeedGate';
import {
  FRESH_START_ACTION_LABEL,
  FRESH_START_CONFIRM_BODY,
  FRESH_START_CONFIRM_BUTTON,
  FRESH_START_CONFIRM_TITLE,
} from '../../src/services/sessionUnreadableEscape';

// Scroll clearance under the floating tab bar, shared by the tab screens' lists.
const TAB_BAR_CLEARANCE = 120;

const localStyles = StyleSheet.create({
  // Spacing.xl matches the journal cards' horizontal margin (was 18, now 20).
  inlineError: { marginHorizontal: Spacing.xl, marginTop: Spacing.sm },
  skeletonRows: { marginHorizontal: Spacing.xl },
  // A quiet text control under the empty prompt: the destructive weight lives in the
  // confirmation it opens, not in the resting state.
  freshStart: {
    minHeight: HitTarget,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
  },
  freshStartText: { fontSize: 13.5, lineHeight: 19, textDecorationLine: 'underline' },
});

export default function JournalTab() {
  const { colors } = useTheme();
  const styles = { ...makeJournalScreenStyles(colors), ...localStyles };
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  const router = useRouter();
  const isFocused = useIsFocused();
  const retireServerPrompt = useJournalStore((s) => s.retireServerPrompt);
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  // Read ONLY for the empty-feed message: a pending take has no row of its own
  // (it lives in the app top bar's peek region), so without this the very first
  // take would leave the feed inviting a duplicate recording.
  const pendingTranscriptions = useJournalStore((s) => s.pendingTranscriptions);
  // Load signals for the empty-feed message (GOO-441): without them a returning
  // user saw the first-run invitation while their entries were still in flight,
  // and the same after a failed fetch — loading, error, and empty were one state.
  const isLoading = useJournalStore((s) => s.isLoading);
  const loadError = useJournalStore((s) => s.error);
  // Set only when the bootstrap could not read the persisted session (GOO-535).
  const sessionUnreadable = useJournalStore((s) => s.sessionUnreadable);
  const { allGranted, refresh: refreshPermission } = usePermissions();
  // The single app-wide recording flow (owned by RecordingProvider).
  const { recording, duration, partialTranscript, error, hint, beginRecord: beginRecordCtx } =
    useRecording();
  const [filter, setFilter] = useState<JournalFilter>('all');

  const jobs = usePipelineJobsContext();
  const { inFlight } = selectPartitionedJobs(jobs);

  const entries = useJournalStore(selectDisplayEntries);
  const pipelineStatuses = useJournalStore((s) => s.pipelineStatuses);

  // The one-time handoff the first time the pipeline finishes (GOO-381).
  //
  // Deliberately scoped to this screen rather than the root layout. Someone deep in settings
  // when their entry lands should not be yanked out of what they were doing; on the journal
  // tab they are plausibly waiting, which is the only place the interruption is welcome.
  //
  // `seen` starts null (unknown) rather than false, so the effect cannot fire in the frame
  // before the persisted flag has been read back. Defaulting to false would hand off once on
  // every cold start until AsyncStorage resolved.
  const [seenFirstCompletion, setSeenFirstCompletion] = useState<boolean | null>(null);
  const handoffFired = useRef(false);

  useEffect(() => {
    let alive = true;
    void hasSeenFirstCompletion()
      .then((v) => { if (alive) setSeenFirstCompletion(v); })
      // A storage read failure must not strand this as null forever, which would disable the
      // handoff silently. Treat it as seen: skipping the moment is a far smaller harm than
      // firing it repeatedly for someone whose flag cannot be written either.
      .catch(() => { if (alive) setSeenFirstCompletion(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (seenFirstCompletion !== false || handoffFired.current) return;
    const target = firstCompletionHandoff({
      entries,
      liveStatuses: pipelineStatuses,
      alreadySeen: false,
      // isFocused, not just "this screen's effect": the tab navigator keeps every tab
      // MOUNTED, so this effect runs while the user is on Mentions, Parts or Settings.
      // Without the focus gate, "scoped to the journal screen" would have been true of the
      // file and false of the behaviour — an entry finishing would yank someone out of
      // whatever they were doing, which is the exact thing this was scoped to avoid.
      canInterrupt: !recording && isFocused,
    });
    if (!target) return;
    // Latched before the await, not after: the effect can re-run while the write is in
    // flight, and two navigations would push the entry screen twice.
    handoffFired.current = true;
    void (async () => {
      try {
        await markFirstCompletionSeen();
      } catch {
        // Persist failed, so navigating now would show the moment again on the next mount,
        // when the flag reads unset. Skipping it entirely is the better failure: a one-time
        // event that fires repeatedly is worse than one that never fires. The latch stays
        // SET so this does not retry in a loop within the current mount.
        return;
      }
      setSeenFirstCompletion(true);
      router.push({ pathname: '/entry/[id]', params: { id: target } });
    })();
  }, [entries, pipelineStatuses, recording, isFocused, seenFirstCompletion, router]);

  const insight = useJournalStore(selectTopInsight);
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
  // Re-read on an account change as well as on mount. The profile is one device-wide record,
  // and `onboardingSeedFor` below withholds it from any account other than the one that gave
  // the answers — so a stale read taken for the previous account must not linger (GOO-556).
  const seedUid = useJournalStore((s) => s.uid);
  useEffect(() => {
    let active = true;
    getOnboardingProfile()
      .then((p) => { if (active) setOnboardingSeed(p); })
      .catch(() => {});
    return () => { active = false; };
  }, [seedUid]);

  // A prompt drawn from the user's own parts + people (or the onboarding seed when
  // none exist yet), rotating once per day. Offset by the local timezone so the day
  // boundary is local midnight, not UTC.
  const prompts = useJournalStore((s) => selectGeneratedPrompts(s, onboardingSeedFor(onboardingSeed, s.uid)));
  const localDay = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000);
  const dayPrompt = pickPrompt(prompts, localDay);

  // The top-ranked server prompt (gap_fill / enrich) wins over the daily
  // reflective one. The server regenerates the set each entry, so an answered
  // prompt drops off on its own — no client answer tracking.
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  // Only prompts a recording answers (reflect / gap_fill / enrich) belong on the card —
  // disambiguate (merge) and rename (GOO-296) prompts are acted on from the Parts
  // screen, so allowlist the record-answerable types.
  const recordAnswerable = filterRecordAnswerablePrompts(serverPrompts);
  // The first-session hook (GOO-379): with exactly one entry, enriched, lead with a
  // prompt naming a part or person found in it. Null in every other case — including
  // the window before the post-enrichment prompt has arrived — and null renders
  // nothing extra, so the card is untouched for everyone else.
  const firstSession = firstSessionPrompt({
    entries,
    liveStatuses: pipelineStatuses,
    parts,
    mentions,
    prompts: recordAnswerable,
  });
  // The record card's swipeable prompt options: the first-session lead (when there is
  // one) + the record-answerable server prompts (priority order) + the daily
  // reflective fallback (GOO-316). The fallback keeps the daily prompt's subject, so a
  // take answering "What is the Critic trying to protect you from?" is stored against
  // the Critic (GOO-716).
  const promptOptions = buildPromptOptions(
    recordAnswerable,
    dayPrompt
      ? { text: dayPrompt.text, subject: dayPrompt.subject }
      : { text: "What's asking for your attention right now?", subject: null },
    firstSession,
  );
  // Which option is selected for recording. The derived clamp keeps the first
  // render valid; the effect then writes the clamp back into state so a later
  // regrow of the pool doesn't spring the pager back to a stale index (e.g. a
  // prompt retires and the selection was past its new end, GOO-318).
  const [promptIndex, setPromptIndex] = useState(0);
  const selectedIndex = Math.max(0, Math.min(promptIndex, promptOptions.length - 1));
  const cardPrompt = promptOptions[selectedIndex];
  // Write the clamp back during render (React's "adjust state while rendering"
  // pattern), not in an effect: an effect committed one frame at the stale index
  // first. Persisting it keeps a later regrow of the pool from springing the pager
  // back to a stale index (a prompt retires past the new end, GOO-318).
  if (promptIndex !== selectedIndex) setPromptIndex(selectedIndex);

  const listRef = useRef<FlatList<JournalFeedItem<JournalEntry>>>(null);
  // One list for entries in either state: still in the pipeline (job joined to its
  // entry by id) and finished. A take that is still transcribing has no row — it
  // lives in the app top bar's peek region, visible from every tab.
  const feed = buildJournalFeed(filtered, inFlight);
  // Split by status, not counted as one total: a failed take and a running one
  // need opposite messages. Same classification the top bar's panel uses.
  const pendingByStatus = pendingCounts(pendingTranscriptions);
  const emptyPrompt = journalEmptyPrompt(
    entries.length,
    pendingByStatus.activeCount,
    pendingByStatus.failedCount,
    isLoading,
    loadError,
    sessionUnreadable,
  );
  // Confirmed through the shared destructive primitive: this discards a session the device can
  // no longer decrypt, and the copy says plainly what that costs (GOO-535).
  const onStartFresh = () =>
    confirmDestructive({
      title: FRESH_START_CONFIRM_TITLE,
      message: FRESH_START_CONFIRM_BODY,
      confirmLabel: FRESH_START_CONFIRM_BUTTON,
      onConfirm: () => void useJournalStore.getState().startFresh(),
    });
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
  //
  // Takes the whole option rather than its pieces: the option now carries a SUBJECT as
  // well as an id and text (GOO-379), and passing three parallel arguments is how the
  // three drift apart — a take saved against the prompt id of one option and the subject
  // of another is not a state any test here could catch. A free take passes null.
  const beginRecord = (option: PromptOption | null, onStart?: () => void) => {
    if (!recording && !allGranted) return;
    // Set the card-display refs ONLY when a fresh start actually commits (the
    // shared flow owns the trial gate + single-start guard), so a blocked or
    // double-tap start can't corrupt them.
    if (
      beginRecordCtx(option?.id ?? null, {
        onStart,
        promptText: option?.text,
        // What the take is ABOUT — the part or person the prompt named — stored on the
        // entry as subject_kind/subject_id. Distinct from the prompt id above, which only
        // says which question was answered and is deleted with the prompt row.
        subject: option?.subject ?? null,
      })
    ) {
      recordingIsFreeRef.current = option === null;
      activePromptIdRef.current = option?.id ?? null;
    }
  };
  const onRecord = () => beginRecord(null);
  // The record card sits above the prompt card — scroll it into view (only when recording
  // actually begins) so the take's own card is what the user is looking at, rather than
  // the prompt list they just left. Nothing streams into it: transcription runs on the
  // whole WAV after stop (see the "Transcription model" comment in
  // src/services/recording.ts), so the card shows elapsed time, not words.
  // cardPrompt itself, not a store lookup by id: the card also offers local fallback
  // prompts whose id is null, and those would echo nothing under an id-based lookup.
  const onRecordPrompt = () =>
    beginRecord(cardPrompt, () =>
      listRef.current?.scrollToOffset({ offset: 0, animated: true }),
    );

  // "Stop asking this". Retire locally first so the pager moves on the next render —
  // selectedIndex is already clamped against promptOptions.length, so dropping the shown
  // prompt needs no index juggling. The server write follows; if it fails the prompt
  // would come back on the next sync, so say so next to the card and offer a retry
  // rather than only telling Sentry.
  const [dismissFailedId, setDismissFailedId] = useState<string | null>(null);
  const persistDismiss = (promptId: string) => {
    setDismissFailedId(null);
    void resolvePrompt(promptId, 'dismissed').catch((e: unknown) => {
      Sentry.captureException(e);
      setDismissFailedId(promptId);
    });
  };
  const onDismissPrompt = (promptId: string) => {
    retireServerPrompt(promptId);
    persistDismiss(promptId);
  };

  return (
    <View style={styles.screen}>
      <FlatList
        ref={listRef}
        data={feed}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => (
          <JournalFeedRow
            item={item}
            onOpenEntry={(id) => router.push({ pathname: '/entry/[id]', params: { id } })}
          />
        )}
        showsVerticalScrollIndicator={false}
        // flex: 1 so the list fills the space below the app top bar, without it
        // a FlatList nested in a flex column can collapse to zero height.
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ paddingTop: topOffset + Spacing.sm, paddingBottom: TAB_BAR_CLEARANCE }}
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
            <JournalGreeting
              todayLabel={formatTodayLabel()}
              lastEntryLabel={lastEntryLabel}
            />
            {/* Surfaces a "these parts might be the same" merge candidate here so it's
                actionable without opening Parts management (GOO-305). */}
            <MergeCandidateBanner />
            <RecordHeroCard
              recording={recording}
              recordDisabled={!allGranted}
              onPermissionGranted={refreshPermission}
              error={error}
              hint={hint}
              promptOptions={promptOptions}
              promptIndex={selectedIndex}
              onPromptIndexChange={setPromptIndex}
              onPress={onRecordPrompt}
              onRecordFree={onRecord}
              onDismissPrompt={onDismissPrompt}
            />
            {dismissFailedId !== null && (
              <InlineError
                message="Couldn’t save that. The prompt may come back."
                onRetry={() => persistDismiss(dismissFailedId)}
                style={styles.inlineError}
              />
            )}
            {insight && (
              <>
                <SectionHead title="Today's brief" action="See all" onAction={() => router.push('/insights')} />
                <InsightBriefCard
                  insight={insight}
                  onPress={() => router.push({ pathname: '/insight/[id]', params: { id: insight.id } })}
                />
              </>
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
          // First load (entries empty + load in flight, the selector's loading case):
          // skeleton rows in the shape the feed is about to take, not a bare spinner.
          entries.length === 0 && isLoading ? (
            <SkeletonRows count={4} style={styles.skeletonRows} />
          ) : (
            <>
              <EmptyPrompt
                text={emptyPrompt.action === 'record' && !allGranted
                  ? 'Your entries will appear here. Microphone access is only needed to record.'
                  : emptyPrompt.text}
                // 'refresh' only for the retry state; every other state keeps the
                // default mic.
                icon={emptyPrompt.action === 'retry' ? 'refresh' : 'mic'}
                onPress={
                  emptyPrompt.action === 'record'
                    ? (allGranted ? onRecord : undefined)
                    : emptyPrompt.action === 'clear-filter'
                      ? () => setFilter('all')
                      : emptyPrompt.action === 'retry'
                        // initialize(), not loadAll(): when auth itself failed the store
                        // holds error with uid still null, and loadAll's `if (!uid) return`
                        // guard makes the tap a silent no-op. initialize re-runs auth and
                        // then loads — the same retry the other three tabs use.
                        ? () => void useJournalStore.getState().initialize()
                        : undefined
                }
              />
              {emptyPrompt.secondary === 'start-fresh' && (
                <Pressable
                  onPress={onStartFresh}
                  accessibilityRole="button"
                  accessibilityLabel={FRESH_START_ACTION_LABEL}
                  style={({ pressed }) => [styles.freshStart, pressed && { opacity: 0.6 }]}
                >
                  <Text style={[styles.freshStartText, { color: colors.textSecondary }]}>
                    {FRESH_START_ACTION_LABEL}
                  </Text>
                </Pressable>
              )}
            </>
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
