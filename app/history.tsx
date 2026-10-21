import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { useJournalStore } from '../src/store/journalStore';
import { usePipelineJobs } from '../src/hooks/usePipelineJobs';
import { useNetworkStatus } from '../src/hooks/useNetworkStatus';
import { pendingCounts } from '../src/components/navigation/peekSurfaceState';
// From their own files, not the journal barrel: the barrel also carries the insight card,
// which imports the recording service, and nothing on this screen records.
import { JournalDayHeader } from '../src/components/journal/JournalDayHeader';
import { JournalFeedRow } from '../src/components/journal/JournalFeedRow';
import { JournalFilterRail } from '../src/components/journal/JournalFilterRail';
import type { JournalFilter } from '../src/components/journal/types';
import { buildJournalFeed } from '../src/components/journal/journalFeedItems';
import { FeedFooter, HISTORY_OFFLINE_MESSAGE, OfflineBanner } from '../src/components/journal/FeedStatus';
import { StartFreshControl } from '../src/components/journal/StartFreshControl';
import {
  emptyPromptIcon,
  filterEntries,
  formatDayHeaderTitle,
  journalEmptyPrompt,
} from '../src/components/journal/journalSelectors';
import { makeJournalScreenStyles } from '../src/components/journal/journalScreenStyles';
import { EmptyPrompt, SkeletonRows } from '../src/components/primitives';
import { GoodPartsIcon } from '../src/components/GoodPartsIcon';
import { ActiveOpacity } from '../src/design-tokens/interaction';
import { HitTarget, Spacing } from '../src/design-tokens/spacing';
import { FontFamilies } from '../src/design-tokens/typography';
import { selectDisplayEntries, selectPartitionedJobs } from '../src/store/journalStoreSelectors';

const localStyles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.screenHorizontal,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    minHeight: HitTarget,
    minWidth: HitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  backText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600' },
  title: { paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.md },
  skeletonRows: { marginHorizontal: Spacing.xl },
});

/**
 * The whole journal, opened from "See all" under the home tab's Recent strip: the feed that
 * used to fill the home tab, with its filter rail, day header and infinite scroll.
 *
 * Its empty state offers no record action, and neither its copy (the 'history' surface of
 * journalEmptyPrompt) nor its glyph promises one. Recording from here would need the microphone
 * request and a place to show a take that fails to start, and both stay on home, one step back,
 * as does the top bar's panel for a pending take. The start-fresh control does move here, since
 * it is not a recording.
 */
export default function HistoryScreen() {
  const { colors, type } = useTheme();
  const styles = { ...makeJournalScreenStyles(colors), ...localStyles };
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [filter, setFilter] = useState<JournalFilter>('all');

  // Its own read, not the tab tree's shared context: this screen is a sibling of (tabs) in the
  // root stack, outside PipelineJobsProvider. The subscriptions under it are ref-counted per
  // entry, so this adds no second listener.
  const jobs = usePipelineJobs();
  const { inFlight } = selectPartitionedJobs(jobs);
  const entries = useJournalStore(selectDisplayEntries);
  // Read ONLY for the empty-feed message: a pending take has no row of its own.
  const pendingTranscriptions = useJournalStore((s) => s.pendingTranscriptions);
  const isLoading = useJournalStore((s) => s.isLoading);
  const loadError = useJournalStore((s) => s.error);
  // Set only when the bootstrap could not read the persisted session (GOO-535).
  const sessionUnreadable = useJournalStore((s) => s.sessionUnreadable);
  // Set after bootstraps in a row sent requests and heard nothing back (GOO-1160).
  const supabaseUnreachable = useJournalStore((s) => s.supabaseUnreachable);

  // Feed pagination (infinite scroll) + live network state. Filters stay
  // client-side over the loaded set; onEndReached pulls the next page when online.
  const loadMoreEntries = useJournalStore((s) => s.loadMoreEntries);
  const hasMoreEntries = useJournalStore((s) => s.hasMoreEntries);
  const isLoadingMore = useJournalStore((s) => s.isLoadingMore);
  const entriesPageError = useJournalStore((s) => s.entriesPageError);
  const online = useNetworkStatus();
  const filtered = filterEntries(entries, filter);
  const feed = buildJournalFeed(filtered, inFlight);

  const pendingByStatus = pendingCounts(pendingTranscriptions);
  const emptyPrompt = journalEmptyPrompt({
    entryCount: entries.length,
    pendingActiveCount: pendingByStatus.activeCount,
    pendingFailedCount: pendingByStatus.failedCount,
    isLoading,
    loadError,
    sessionUnreadable,
    supabaseUnreachable,
    surface: 'history',
  });

  return (
    <View style={styles.screen}>
      <FlatList
        testID="history-feed"
        data={feed}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => (
          <JournalFeedRow
            item={item}
            onOpenEntry={(id) => router.push({ pathname: '/entry/[id]', params: { id } })}
          />
        )}
        showsVerticalScrollIndicator={false}
        // flex: 1 so the list fills the screen, without it a FlatList nested in a flex
        // column can collapse to zero height.
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom }}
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
            <View style={styles.header}>
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={() => router.back()}
                style={styles.backButton}
                accessibilityRole="button"
                accessibilityLabel="Back"
              >
                <GoodPartsIcon name="chevronLeft" size={15} color={colors.primary} />
                <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
              </TouchableOpacity>
            </View>
            <Text style={[type.display, styles.title]} accessibilityRole="header">
              Your journal
            </Text>
            {!online && <OfflineBanner message={HISTORY_OFFLINE_MESSAGE} />}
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
                text={emptyPrompt.text}
                // Never the mic: in this frame it is home's record prompt, and nothing here records.
                icon={emptyPromptIcon(emptyPrompt.action, false)}
                onPress={
                  // The 'history' surface never offers 'record': History has no record action.
                  emptyPrompt.action === 'clear-filter'
                    ? () => setFilter('all')
                    : emptyPrompt.action === 'retry'
                      // initialize(), not loadAll(): when auth itself failed the store
                      // holds error with uid still null, and loadAll's `if (!uid) return`
                      // guard makes the tap a silent no-op. initialize re-runs auth and
                      // then loads — the same retry the other tabs use.
                      ? () => void useJournalStore.getState().initialize()
                      : undefined
                }
              />
              {emptyPrompt.secondary === 'start-fresh' && <StartFreshControl />}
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
