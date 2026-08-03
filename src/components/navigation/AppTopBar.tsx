import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { useRevenueCat } from '../../revenuecat/provider';
import { useRecording } from '../recording/RecordingProvider';
import { selectPartitionedJobs } from '../../store/journalStoreSelectors';
import { LogoMark } from '../primitives';
import { JournalTopBarActions } from '../journal/JournalTopBarActions';
import { usePipelineJobsContext } from './PipelineJobsProvider';
import { APP_TOP_BAR_HEIGHT, shouldRenderAppTopBar } from './appTopBarMetrics';
import { ActivityPeekStrip } from './ActivityPeekStrip';
import { ActivityDrawer } from './ActivityDrawer';
import { activityControlMode, peekSummary, shouldShowPeek } from './activityDrawerState';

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
  const pathname = usePathname();
  const { isPro } = useRevenueCat();
  const { showPaywall, recording } = useRecording();
  const jobs = usePipelineJobsContext();
  const { inFlight, failedCount, activityCount } = selectPartitionedJobs(jobs);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const showPeek = shouldShowPeek(inFlight.length, recording);
  const summary = peekSummary(inFlight);
  // Collapse the drawer whenever the peek is not eligible, so it can't be left
  // open behind a recording take.
  const open = drawerOpen && showPeek;

  // Reset the underlying toggle when masked, not just the rendered `open` value,
  // so the drawer doesn't silently resurrect open once showPeek becomes true again
  // with no tap from the user (e.g. after a recording take ends).
  useEffect(() => {
    if (!showPeek) setDrawerOpen(false);
  }, [showPeek]);

  const goToJob = (id: string) => {
    setDrawerOpen(false);
    router.push({ pathname: '/activity/[id]', params: { id } });
  };
  const goToActivity = () => {
    setDrawerOpen(false);
    router.push('/activity');
  };

  // Bail AFTER every hook has run, never before, or the hook order changes on the
  // render where the route flips and React tears the component down.
  if (!shouldRenderAppTopBar(pathname)) return null;

  return (
    <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: colors.background }]}>
      <View style={styles.row}>
        <LogoMark />
        <View style={{ flex: 1 }} />
        <JournalTopBarActions
          isPro={isPro}
          activityCount={activityCount}
          inFlightCount={inFlight.length}
          failedCount={failedCount}
          activityMode={activityControlMode(showPeek, open)}
          onOpenPro={showPaywall}
          onOpenSettings={() => router.push('/settings')}
          onOpenActivity={() => (showPeek ? setDrawerOpen((v) => !v) : goToActivity())}
        />
      </View>
      {showPeek && summary && (
        <ActivityPeekStrip
          summary={summary}
          expanded={open}
          onPress={() => setDrawerOpen((v) => !v)}
        />
      )}
      <ActivityDrawer open={open} jobs={inFlight} onOpenJob={goToJob} onSeeAll={goToActivity} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  row: {
    height: APP_TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
});
