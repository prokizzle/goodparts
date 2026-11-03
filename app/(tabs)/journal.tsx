import { ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import * as Sentry from '@sentry/react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useIsFocused } from 'expo-router';
import { useTabScrollToTop } from '../../src/components/navigation/useTabScrollToTop';
import { useTheme } from '../../src/theme/ThemeContext';
import { useJournalStore } from '../../src/store/journalStore';
import { firstCompletionHandoff } from '../../src/components/journal/firstCompletionHandoff';
import { hasSeenFirstCompletion, markFirstCompletionSeen } from '../../src/services/firstCompletionSeen';
import { useRecording } from '../../src/components/recording/RecordingProvider';
import { TrialOneLeftNotice } from '../../src/components/journal/TrialOneLeftNotice';
import { trialOneLeftLine } from '../../src/components/paywall/trialRevealCopy';
import { useTrialNotice } from '../../src/hooks/useTrialNotice';
import { oneLeftNoticeDue } from '../../src/services/trialNotices';
import { STAYS_READABLE_AFTER_TRIAL } from '../../src/services/trialReveal';
import { usePipelineJobsContext } from '../../src/components/navigation/PipelineJobsProvider';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { pendingCounts } from '../../src/components/navigation/peekSurfaceState';
import { usePermissions } from '../../src/hooks/usePermissions';
import { MicrophoneAccess } from '../../src/components/permissions/MicrophoneAccess';
import {
  EntryCompletionCard,
  InsightBriefCard,
  JournalFeedRow,
  JournalGreeting,
  MergeCandidateBanner,
  PromptCardList,
  RecordHeroFooter,
  SpeakFreelyButton,
} from '../../src/components/journal';
import { buildJournalFeed } from '../../src/components/journal/journalFeedItems';
import { RECENT_COUNT, recentFeed } from '../../src/components/journal/recentFeed';
import { HOME_OFFLINE_MESSAGE, OfflineBanner } from '../../src/components/journal/FeedStatus';
import { StartFreshControl } from '../../src/components/journal/StartFreshControl';
import { MoreWaysToBegin } from '../../src/components/journal/moreWays/MoreWaysToBegin';
import { EmptyPrompt, InlineError, SectionHead, SectionLink, SkeletonRows } from '../../src/components/primitives';
import { Spacing } from '../../src/design-tokens/spacing';
import { emptyPromptIcon, formatTodayLabel, journalEmptyPrompt } from '../../src/components/journal/journalSelectors';
import { useNetworkStatus } from '../../src/hooks/useNetworkStatus';
import { makeJournalScreenStyles } from '../../src/components/journal/journalScreenStyles';
import {
  selectDisplayEntries,
  selectTopInsight,
  selectLastEntryLabel,
  selectPartitionedJobs,
} from '../../src/store/journalStoreSelectors';
import { withoutPendingTakePrompts, type PromptOption } from '../../src/components/journal/promptGenerator';
import { promptOptionKey } from '../../src/components/journal/homePromptOptions';
import { SPEAK_FREELY_KEY, recordStatusPlacement } from '../../src/components/journal/recordStatusPlacement';
import { useHomePromptOptions } from '../../src/hooks/useHomePromptOptions';
import { useBlockedStartAnnouncement } from '../../src/hooks/useBlockedStartAnnouncement';
import { useEntryCompletionCard } from '../../src/hooks/useEntryCompletionCard';
import { useAgoEcho } from '../../src/hooks/useAgoEcho';
import { AgoCard } from '../../src/components/journal/ago/AgoCard';
import { usePromptNewChips } from '../../src/hooks/usePromptNewChips';
import { useReduceMotionLive } from '../../src/hooks/useReduceMotionLive';
import { useScreenEntered } from '../../src/hooks/useScreenEntered';
import { CardEntrance } from '../../src/components/journal/CardEntrance';
import { CardExit } from '../../src/components/journal/CardExit';
import { entranceReduceMotion } from '../../src/components/journal/cardEntranceMotion';
import { accountDataKey } from '../../src/hooks/useResetOnAccountChange';
import { loadEntryFindings } from '../../src/supabase/journal';

// Scroll clearance under the floating tab bar, shared by the tab screens' lists.
const TAB_BAR_CLEARANCE = 120;

const localStyles = StyleSheet.create({
  // Spacing.xl matches the journal cards' horizontal margin (was 18, now 20).
  inlineError: { marginHorizontal: Spacing.xl, marginTop: Spacing.sm },
  // The spacing the section head used to give the insight, now that it leads the screen.
  insight: { marginTop: Spacing.xl },
  // The grant row, or the recording status when it has no control of its own to sit under.
  recordStatus: { marginHorizontal: Spacing.xl },
  // "See all" under the insight card, now that it has no section head: the section heads' own
  // link, at the same trailing edge as Recent's.
  seeAllInsights: { alignSelf: 'flex-end', marginRight: Spacing.screenHorizontal },
  skeletonRows: { marginHorizontal: Spacing.xl },
});

export default function JournalTab() {
  const { colors } = useTheme();
  const styles = { ...makeJournalScreenStyles(colors), ...localStyles };
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  // A tap on this tab while it is in view scrolls it to the top (goodparts-avw).
  const scrollRef = useTabScrollToTop();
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
  // Set after bootstraps in a row sent requests and heard nothing back (GOO-1160).
  const supabaseUnreachable = useJournalStore((s) => s.supabaseUnreachable);
  const { allGranted, refresh: refreshPermission } = usePermissions();
  // The single app-wide recording flow (owned by RecordingProvider). `takeInFlight` is the
  // condition the provider's own start guard uses, so home's controls cannot disagree with it.
  const { recording, takeInFlight, error, hint, beginRecord: beginRecordCtx, handOffRecordTap, trialMoment } = useRecording();
  // A blocked start's status is drawn under the control that raised it; this also speaks it, or
  // hands it to the provider if home goes before the start settles (GOO-732).
  const noteRecordTap = useBlockedStartAnnouncement({ error, hint, recording, takeInFlight }, handOffRecordTap);

  const jobs = usePipelineJobsContext();
  const { inFlight } = selectPartitionedJobs(jobs);

  const entries = useJournalStore(selectDisplayEntries);
  const pipelineStatuses = useJournalStore((s) => s.pipelineStatuses);
  // The store's own rows, not the display copies: those drop the entry's subject.
  const storeEntries = useJournalStore((s) => s.entries);
  const storedPrompts = useJournalStore((s) => s.serverPrompts);
  // The prompts Home lists: a pending take's prompt is held back (GOO-730), so the card's
  // "N new prompts below" and the New chips count only cards that are actually there.
  // Memoized: the completion card reads again when this list changes identity.
  const serverPrompts = useMemo(
    () => withoutPendingTakePrompts(storedPrompts, pendingTranscriptions),
    [storedPrompts, pendingTranscriptions],
  );
  const uid = useJournalStore((s) => s.uid);
  const accountDataGeneration = useJournalStore((s) => s.accountDataGeneration);
  const loadsApplied = useJournalStore((s) => s.loadsApplied);
  const accountKey = accountDataKey(uid, accountDataGeneration);
  // One free entry left (GOO-1151): once per account, after the fourth free entry is admitted.
  // Only while Home has focus: the tab stays mounted behind the others, and marking the line
  // shown there would spend it unseen.
  const oneLeft = useTrialNotice('one_left', uid, (shown) => isFocused && oneLeftNoticeDue({ moment: trialMoment, shown }));
  // The cards' provenance lines, and the completion card's subject, name things from the store's rows.
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  const reduceMotion = useReduceMotionLive();
  // The card entrances decide on their first frame, before the live check resolves: the launch
  // value fills that gap (goodparts-5gj).
  const entranceReduce = entranceReduceMotion(reduceMotion, useReducedMotion());
  // The splash's redirect pushes this screen in; cards mounted during the slide wait for its end.
  const entranceReady = useScreenEntered();

  // "What this entry found" (GOO-911, decision 033): an entry finishing in this session, at the
  // top of Home. Supabase only, like the letter and self-finding rows.
  const completion = useEntryCompletionCard({
    entries: storeEntries,
    pipelineStatuses,
    serverPrompts,
    parts,
    mentions,
    accountKey,
    isFocused,
    takeInFlight,
    loadFindings: loadEntryFindings,
  });
  const { card: completionCard, dismiss: dismissCompletion, dismissEntry: dismissCompletionEntry } = completion;
  // Opening the card's entry from Home, by any route, is having seen it.
  const openEntry = (id: string) => {
    dismissCompletionEntry(id);
    router.push({ pathname: '/entry/[id]', params: { id } });
  };
  // Server prompts that arrived since Home was last seen wear a "New" chip.
  const newPromptIds = usePromptNewChips({
    isFocused,
    loaded: loadsApplied > 0,
    serverPrompts,
    accountKey,
  });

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
        // Read the flag again: the copy this screen read on mount goes stale while home stays
        // mounted. Opening an enriched entry (the entry screen) or the foreground handoff burns
        // it meanwhile, and pushing now would reopen an entry the user has already read.
        if (await hasSeenFirstCompletion()) {
          setSeenFirstCompletion(true);
          return;
        }
        await markFirstCompletionSeen();
      } catch {
        // Persist failed, so navigating now would show the moment again on the next mount,
        // when the flag reads unset. Skipping it entirely is the better failure: a one-time
        // event that fires repeatedly is worse than one that never fires. The latch stays
        // SET so this does not retry in a loop within the current mount. A failed read skips
        // it the same way.
        return;
      }
      setSeenFirstCompletion(true);
      dismissCompletionEntry(target);
      router.push({ pathname: '/entry/[id]', params: { id: target } });
    })();
  }, [entries, pipelineStatuses, recording, isFocused, seenFirstCompletion, router, dismissCompletionEntry]);

  const insight = useJournalStore(selectTopInsight);
  const lastEntryLabel = useJournalStore(selectLastEntryLabel);

  // Live network state, for the offline banner under the prompt list. Pagination and the
  // filter live on History (/history), with the rest of the feed.
  const online = useNetworkStatus();

  // The home tab's prompt cards, one per option: the first-session lead (when there is one)
  // + the record-answerable server prompts (priority order) + the daily reflective fallback.
  // One app-wide instance (HomePromptOptionsProvider) that the prompt detail screen reads too,
  // so a card's key resolves to the same option there.
  const { options: promptOptions, localDay } = useHomePromptOptions();
  // Ago (GOO-766): one past entry echoed on its anniversary, once a day, while no completion card shows.
  const { echo: agoEcho, dismiss: dismissAgo } = useAgoEcho({ accountKey, localDay, revision: loadsApplied });

  // The Recent strip: the newest rows of the same feed History shows, unfiltered. One list for
  // entries in either state: still in the pipeline (job joined to its entry by id) and
  // finished. A take that is still transcribing has no row — it lives in the app top bar's
  // peek region, visible from every tab.
  const recent = recentFeed(buildJournalFeed(entries, inFlight));
  // Split by status, not counted as one total: a failed take and a running one
  // need opposite messages. Same classification the top bar's panel uses.
  const pendingByStatus = pendingCounts(pendingTranscriptions);
  const emptyPrompt = journalEmptyPrompt({
    entryCount: entries.length,
    pendingActiveCount: pendingByStatus.activeCount,
    pendingFailedCount: pendingByStatus.failedCount,
    isLoading,
    loadError,
    sessionUnreadable,
    supabaseUnreachable,
  });
  // Whether tapping the empty prompt's record action starts a take. Its glyph and its onPress both
  // read this, so the prompt never wears the mic without being the button.
  const canRecordHere = allGranted === true && !takeInFlight;
  // The key of home's last record tap, so the flow's error and hint show under the control that
  // raised them (recordStatusPlacement). Cleared when home loses focus: a take started on
  // another screen is not this tap's, so its status goes above the list.
  const [lastRecordTap, setLastRecordTap] = useState<string | null>(null);
  useEffect(() => {
    if (!isFocused) setLastRecordTap(null);
  }, [isFocused]);
  const showGrantRow = !allGranted && !recording;
  const statusAt = recordStatusPlacement(lastRecordTap, promptOptions, showGrantRow);
  const recordStatus = <RecordHeroFooter error={error} hint={hint} />;
  // Under a card's Record pill, which sits at the card's leading edge rather than centred.
  const cardRecordStatus = <RecordHeroFooter error={error} hint={hint} align="start" />;

  // Every record control on home: a prompt card's Record (its whole option) or Speak freely
  // (null). Hands off to the shared flow, which owns the trial gate, single-start guard and
  // paywall, and retires the answered prompt when the take stops (GOO-318, GOO-719).
  //
  // Takes the whole option rather than its pieces: the option carries a SUBJECT as well as
  // an id and text (GOO-379), and passing three parallel arguments is how the three drift
  // apart — a take saved against the prompt id of one option and the subject of another is
  // not a state any test here could catch.
  const onRecordOption = (option: PromptOption | null) => {
    // Home never stops a take: every control that calls this is disabled while one is in
    // flight, and beginRecordCtx is a stop toggle while recording. RecordingSheet owns stop.
    if (!allGranted || takeInFlight) return;
    setLastRecordTap(option ? promptOptionKey(option) : SPEAK_FREELY_KEY);
    beginRecordCtx(option?.id ?? null, {
      promptText: option?.text,
      // The card the take answers, so an open prompt screen for it treats the take as its own.
      promptKey: option ? promptOptionKey(option) : undefined,
      // What the take is ABOUT — the part or person the prompt named — stored on the entry
      // as subject_kind/subject_id. Distinct from the prompt id above, which only says which
      // question was answered and is deleted with the prompt row.
      subject: option?.subject ?? null,
      // How the tap went, so only a status it raised is spoken: dispatched on this tap, or the gate
      // that refused it.
      onStart: () => noteRecordTap('dispatched'),
      onRefused: noteRecordTap,
    });
  };

  // "Stop asking this". Retire locally first so the card leaves the list on the next
  // render. The server write follows; if it fails the prompt would come back on the next
  // sync, so say so under the cards and offer a retry rather than only telling Sentry.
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
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        // flex: 1 so the scroll view fills the space below the app top bar.
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ paddingTop: topOffset + Spacing.sm, paddingBottom: TAB_BAR_CLEARANCE }}
      >
        <JournalGreeting
          todayLabel={formatTodayLabel()}
          lastEntryLabel={lastEntryLabel}
        />
        {/* goodparts-jss (MOT-07): a dismissed card folds away and the feed closes the gap. */}
        {oneLeft.visible && (
          <CardExit onDismiss={oneLeft.dismiss}>
            {(leave) => <TrialOneLeftNotice text={trialOneLeftLine(STAYS_READABLE_AFTER_TRIAL)} onDismiss={leave} />}
          </CardExit>
        )}
        {completionCard && (
          <CardExit key={completionCard.entryId} onDismiss={dismissCompletion}>
            {(leave) => (
              <EntryCompletionCard
                summary={completionCard.summary}
                onOpen={() => openEntry(completionCard.entryId)}
                onDismiss={leave}
                reduceMotion={reduceMotion}
              />
            )}
          </CardExit>
        )}
        {!completionCard && agoEcho && (
          <CardEntrance key={agoEcho.entryId} slot={0} reduceMotion={entranceReduce} ready={entranceReady}>
            <CardExit onDismiss={dismissAgo}>
              {(leave) => (
                <AgoCard
                  echo={agoEcho}
                  onOpen={() => {
                    dismissAgo();
                    openEntry(agoEcho.entryId);
                  }}
                  onDismiss={leave}
                />
              )}
            </CardExit>
          </CardEntrance>
        )}
        {/* Surfaces a "these parts might be the same" merge candidate here so it's
            actionable without opening Parts management (GOO-305). */}
        <MergeCandidateBanner />
        {/* The insight leads: it is the proof the app listened. Nothing renders in its
            place when there is none yet, so the prompt cards move up. */}
        {/* Keyed by insight, so a new one arrives with an entrance and a re-render does not. */}
        {insight && (
          <CardEntrance key={insight.id} slot={1} reduceMotion={entranceReduce} ready={entranceReady}>
            <View style={styles.insight}>
              <InsightBriefCard
                insight={insight}
                onPress={() => router.push({ pathname: '/insight/[id]', params: { id: insight.id } })}
              />
              <SectionLink
                label="See all"
                accessibilityLabel="See all insights"
                onPress={() => router.push('/insights')}
                style={styles.seeAllInsights}
              />
            </View>
          </CardEntrance>
        )}
        {/* The grant row goes above the cards, because it explains why their Record buttons
            are disabled. RecordingSheet shows a live take on every screen but neither this
            request nor the flow's error and hint, so both stay on home. The status goes here
            only when no control on home raised it. */}
        <View style={styles.recordStatus}>
          {showGrantRow
            ? <MicrophoneAccess onGranted={refreshPermission} />
            : statusAt.at === 'aboveList' && recordStatus}
        </View>
        <PromptCardList
          options={promptOptions}
          parts={parts}
          mentions={mentions}
          recordDisabled={!allGranted}
          takeInFlight={takeInFlight}
          onRecord={onRecordOption}
          onOpen={(key) => router.push({ pathname: '/prompt/[key]', params: { key } })}
          onOpenSource={openEntry}
          onDismiss={onDismissPrompt}
          recordStatus={statusAt.at === 'card' ? { key: statusAt.key, node: cardRecordStatus } : undefined}
          newIds={newPromptIds}
          entrance={{ firstSlot: 2, reduceMotion: entranceReduce, ready: entranceReady }}
        />
        {dismissFailedId !== null && (
          <InlineError
            message="Couldn’t save that. The prompt may come back."
            onRetry={() => persistDismiss(dismissFailedId)}
            style={styles.inlineError}
          />
        )}
        {/* Home's primary control (GOO-977): a take with no prompt. */}
        <SpeakFreelyButton onRecord={onRecordOption} disabled={!allGranted || takeInFlight} />
        {statusAt.at === 'speakFreely' && <View style={styles.recordStatus}>{recordStatus}</View>}
        {/* The self-finding practice, Ask your journal and the unsent letter, behind one row
            (GOO-977). */}
        <MoreWaysToBegin />
        {!online && <OfflineBanner message={HOME_OFFLINE_MESSAGE} />}
        {/* "See all" only once there is an entry. With none, History would show the same empty
            prompt, and home keeps that prompt's controls, start fresh included. */}
        <SectionHead
          title="Recent"
          action={entries.length > 0 ? 'See all' : undefined}
          actionLabel="See all entries"
          onAction={() => router.push('/history')}
        />
        {recent.length > 0 ? (
          recent.map((item, index) => (
            // After the prompt cards, so a first mount reads top to bottom.
            <CardEntrance key={item.key} slot={2 + promptOptions.length + index} reduceMotion={entranceReduce} ready={entranceReady}>
              <JournalFeedRow item={item} onOpenEntry={openEntry} />
            </CardEntrance>
          ))
        ) : isLoading ? (
          // First load (entries empty + load in flight, the selector's loading case):
          // skeleton rows in the shape the strip is about to take, not a bare spinner.
          <SkeletonRows count={RECENT_COUNT} style={styles.skeletonRows} />
        ) : (
          <>
            <EmptyPrompt
              text={emptyPrompt.action === 'record' && !allGranted
                ? 'Your entries will appear here. Microphone access is only needed to record.'
                : emptyPrompt.text}
              icon={emptyPromptIcon(emptyPrompt.action, canRecordHere)}
              onPress={
                // Not a button while a take is live either: it would be one more control
                // that does nothing, since home never stops a take.
                emptyPrompt.action === 'record'
                  ? (canRecordHere ? () => onRecordOption(null) : undefined)
                  : emptyPrompt.action === 'retry'
                    // initialize(), not loadAll(): when auth itself failed the store
                    // holds error with uid still null, and loadAll's `if (!uid) return`
                    // guard makes the tap a silent no-op. initialize re-runs auth and
                    // then loads — the same retry the other three tabs use.
                    ? () => void useJournalStore.getState().initialize()
                    : undefined
              }
            />
            {emptyPrompt.secondary === 'start-fresh' && <StartFreshControl />}
          </>
        )}
        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}
