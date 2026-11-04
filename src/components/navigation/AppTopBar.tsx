import { useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { ZIndex } from '../../design-tokens/zIndex';
import { useRevenueCat } from '../../revenuecat/provider';
import { useRecording } from '../recording/RecordingProvider';
import { useJournalStore } from '../../store/journalStore';
import { selectPartitionedJobs } from '../../store/journalStoreSelectors';
import { discardTranscription, retryTranscription } from '../../services/recording';
import { LogoMark } from '../primitives';
import { JournalTopBarActions } from '../journal/JournalTopBarActions';
import { usePipelineJobsContext } from './PipelineJobsProvider';
import { APP_TOP_BAR_HEIGHT, appTopBarRowOverflow } from './appTopBarMetrics';
import { ActivityPeekStrip } from './ActivityPeekStrip';
import { ActivityDrawer } from './ActivityDrawer';
import { PendingTakePeek } from './PendingTakePeek';
import { shouldShowPeek } from './activityDrawerState';
import { activityCounts, resolvePeekSurface } from './peekSurfaceState';
import { useAppTopBarInset } from './AppTopBarInsetContext';
import { discardPendingTake, retryPendingTake } from './pendingTakeActions';
import { useNeedsYouCount } from '../activity/needsYou/useNeedsYouCount';
import { useDecisionArrivalAnnouncement } from '../../hooks/useDecisionArrivalAnnouncement';

/**
 * The persistent app header. Rendered ONCE above <Tabs> so it never remounts on a
 * tab change — a navigator-owned header is per-screen and would reset the activity
 * drawer's open state every time the user switched tabs.
 *
 * It owns the safe-area top inset for the whole tab tree; screens underneath pad
 * with appTopBarContentOffset() rather than adding insets.top themselves.
 */
export function AppTopBar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isPro } = useRevenueCat();
  const { showPaywall, takeInFlight: recording } = useRecording();
  const jobs = usePipelineJobsContext();
  const partitioned = selectPartitionedJobs(jobs);
  const { inFlight } = partitioned;
  const pending = useJournalStore((s) => s.pendingTranscriptions);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const { inFlightCount, failedCount, activityCount } = activityCounts(partitioned, pending);
  // Open "Needs you" decisions (GOO-941): the same visible-card count the activity screen shows.
  const storeLoaded = useJournalStore((s) => s.loadsApplied > 0);
  const needsYouCount = useNeedsYouCount();
  useDecisionArrivalAnnouncement(needsYouCount, storeLoaded);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Published to the screens underneath, which pad by it (GOO-368): the peek region, plus
  // however far the row grew past its 54 at large text sizes (goodparts-v7i, A11Y-13). The
  // row is minHeight, so it can grow; reporting only the peek would hide its growth.
  const { setPeekHeight } = useAppTopBarInset();
  const [peekRegion, setPeekRegion] = useState(0);
  const [rowOverflow, setRowOverflow] = useState(0);
  useLayoutEffect(() => {
    setPeekHeight(peekRegion + rowOverflow);
  }, [peekRegion, rowOverflow, setPeekHeight]);

  // The peek region holds ONE occupant: a pending take outranks the pipeline
  // strip, which stays reachable through the drawer.
  const surface = resolvePeekSurface({ pending, jobs: inFlight, isRecording: recording });
  // Drawer eligibility tracks the JOBS, not the region — a pending take covering
  // the strip must not also disable the drawer that lists what follows it.
  const showPeek = shouldShowPeek(inFlight.length, recording);
  // Collapse the drawer whenever the peek is not eligible, so it can't be left
  // open behind a recording take.
  const open = drawerOpen && showPeek;

  // Reset the underlying toggle when masked, not just the rendered `open` value,
  // so the drawer doesn't silently resurrect open once showPeek becomes true again
  // with no tap from the user (e.g. after a recording take ends). Adjusted during
  // render (React's "state from props" pattern), not in an effect: an effect would
  // commit one render with the stale toggle and then re-render to fix it.
  if (!showPeek && drawerOpen) setDrawerOpen(false);

  // The two controls carried over from the retired feed card, and the only path
  // back from a failed take: Retry re-enqueues the SAME on-disk WAV (recording.ts
  // re-fires onPending, which upserts the take back to 'transcribing') rather than
  // asking the user to speak again; Discard drops it now and deletes the WAV plus
  // its durable queue record, so the audio is never orphaned.
  // A retry that finds no durable record cannot ever succeed — the audio is gone.
  // Clear the take rather than leaving a dead Retry button pinned to every tab;
  // recording.ts reports the orphan to Sentry, so it is not lost silently.
  const onRetryPending = (jobId: string) => {
    void retryPendingTake(jobId, retryTranscription, resolvePendingTranscription);
  };
  const onDiscardPending = (jobId: string) => {
    discardPendingTake(jobId, resolvePendingTranscription, discardTranscription);
  };

  const goToJob = (id: string) => {
    setDrawerOpen(false);
    router.push({ pathname: '/activity/[id]', params: { id } });
  };
  const goToActivity = () => {
    setDrawerOpen(false);
    router.push('/activity');
  };

  return (
    <View
      // GOO-442: the bar is deliberately canvas-coloured (seamless when the
      // screen is at rest) — the EDGE carries the boundary, so content
      // scrolling underneath stops at a visible line instead of vanishing.
      // The hairline reads 4.7 L* over the light canvas, 8.6 over the dark.
      style={[
        styles.bar,
        { paddingTop: insets.top, backgroundColor: colors.background, borderBottomColor: colors.hairline },
      ]}
    >
      <View
        testID="app-top-bar-row"
        style={styles.row}
        onLayout={(e) => setRowOverflow(appTopBarRowOverflow(e.nativeEvent.layout.height))}
      >
        <LogoMark />
        <View style={{ flex: 1 }} />
        <JournalTopBarActions
          isPro={isPro}
          activityCount={activityCount}
          inFlightCount={inFlightCount}
          failedCount={failedCount}
          needsYouCount={needsYouCount}
          onOpenPro={() => showPaywall('upgrade_button')}
          onOpenSettings={() => router.push('/settings')}
          // GOO-475: always navigate. The drawer is opened by the peek strip's
          // chevron alone; the button formerly toggled the drawer while the
          // peek was eligible, which made the activity screen unreachable at
          // exactly the moment it had something to show.
          onOpenActivity={goToActivity}
        />
      </View>
      {/* Measured, not computed: the screens underneath pad by this height, and the
          region has three of them (absent, a one-line strip, a failed take with two lines
          plus controls). Reporting 0 when nothing shows is what restores the original
          no-peek offset exactly. See AppTopBarInsetContext (GOO-368). */}
      {/* Deliberately NOT keyed by occupant. The key was inherited from the animation
          this replaced, where it forced the entrance to replay; with the animation gone
          its only remaining effect is to remount the wrapper, which drops the measured
          height to 0 and re-measures — widening the one-frame window where the screens
          below are still padding for the old height. Unkeyed, React reuses the view and
          the height changes in a single layout pass. */}
      <View onLayout={(e) => setPeekRegion(e.nativeEvent.layout.height)}>
        {/* No entering/exiting layout animation here. It used to slide in with
            SlideInUp, and this was the only Reanimated layout animation in the app —
            inside a `position: absolute` parent, where the entering view could be left
            translated out of view while still occupying its layout box. That is exactly
            the reported symptom: blank space in the bar with nothing drawn in it
            (GOO-368). An animation is worth having back, but not one that can strand the
            surface it is announcing; it would need a measured height driving a shared
            value rather than a layout animation. */}
        {surface.kind === 'pending' && (
          <PendingTakePeek
            content={surface.content}
            onRetry={onRetryPending}
            onDiscard={onDiscardPending}
            onDismiss={resolvePendingTranscription}
          />
        )}
        {surface.kind === 'jobs' && (
          <ActivityPeekStrip
            summary={surface.summary}
            expanded={open}
            onPress={() => setDrawerOpen((v) => !v)}
          />
        )}
      </View>
      <ActivityDrawer open={open} jobs={inFlight} onOpenJob={goToJob} onSeeAll={goToActivity} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: ZIndex.header,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // minHeight: chrome text is capped (maxFontSizeMultiplier), but whatever still grows the
  // row is measured and published, so the screens below never sit under it.
  row: {
    minHeight: APP_TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.md,
  },
});
