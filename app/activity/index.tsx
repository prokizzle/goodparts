import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  ScrollView,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { STATUS_FILTERS, StatusFilter } from '../../src/design-tokens/colors';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { FontFamilies, Typography } from '../../src/design-tokens/typography';
import { useTheme } from '../../src/theme/ThemeContext';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { useJournalStore } from '../../src/store/journalStore';
import { discardTranscription, retryTranscription } from '../../src/services/recording';
import { QueueList } from '../../src/components/activity/QueueList';
import { FilterChip } from '../../src/components/journal';
import {
  buildActivityQueueItems,
  hasAnyQueuedJobs,
  filterJobsByStatus,
} from '../../src/components/activity/activityQueueUtils';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import {
  discardPendingTake,
  retryPendingTake,
} from '../../src/components/navigation/pendingTakeActions';
import { NeedsYouSection } from '../../src/components/activity/needsYou/NeedsYouSection';
import { NEEDS_YOU_FOCUS, QUEUE_TITLE } from '../../src/components/activity/needsYou/needsYouCopy';
import { needsYouScrollY } from '../../src/components/activity/needsYou/needsYouFocus';
import { useNeedsYouCount } from '../../src/components/activity/needsYou/useNeedsYouCount';
import { emptyQueueCopy } from '../../src/components/activity/activityEmptyState';
import { useReduceMotionLive } from '../../src/hooks/useReduceMotionLive';
import { focusAccessibilityLater } from '../../src/utils/accessibilityFocus';


// Single activity screen: the grouped Working / Waiting / Complete queue. Reached
// from the journal (top-bar button + pipeline banner); job cards open the detail.
// The pipeline-status filter lives here (moved off the journal feed, GOO-310) —
// tracking a job's progress is what it's actually for.
// "Needs you" (GOO-941) sits above the queue: the decisions jobs produced, kept visually apart so
// the status screen does not turn into a to-do list. `?focus=needs-you` (the banners' "View all")
// scrolls to it once per arrival, as soon as it has laid out with content, and moves
// screen-reader focus to its heading, again when the push transition ends (VoiceOver otherwise
// moves focus to the new screen's first element then). The queue has its own heading, so the
// screen reads as two peer sections.

type TransitionEvents = { addListener: (event: 'transitionEnd', cb: () => void) => () => void };

const focusLater = (ref: RefObject<ViewInstance | null>) => void focusAccessibilityLater(ref);

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const needsYouHeadingRef = useRef<ViewInstance>(null);
  const queueHeadingRef = useRef<ViewInstance>(null);
  const focusedNeedsYou = useRef(false);
  const reduceMotion = useReduceMotionLive();
  // The stack's own event, which the untyped root navigation does not list.
  const navigation = useNavigation() as unknown as TransitionEvents;
  const needsYouCount = useNeedsYouCount();
  const onNeedsYouLayout = (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    if (focus !== NEEDS_YOU_FOCUS || focusedNeedsYou.current || height === 0) return;
    focusedNeedsYou.current = true;
    scrollRef.current?.scrollTo({ y: needsYouScrollY(y, insets.top, Spacing.sm), animated: reduceMotion === false });
    focusLater(needsYouHeadingRef);
  };
  useEffect(
    () =>
      navigation.addListener('transitionEnd', () => {
        if (focusedNeedsYou.current) focusLater(needsYouHeadingRef);
      }),
    [navigation],
  );
  const onNeedsYouEmptied = useCallback(() => focusLater(queueHeadingRef), []);
  const jobs = usePipelineJobs();
  const pending = useJournalStore((s) => s.pendingTranscriptions);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const items = buildActivityQueueItems(jobs, pending);
  const filteredItems = filterJobsByStatus(items, statusFilter);
  const empty = emptyQueueCopy(statusFilter !== 'all', needsYouCount);
  const onRetryPending = (jobId: string) => {
    void retryPendingTake(jobId, retryTranscription, resolvePendingTranscription);
  };
  const onDiscardPending = (jobId: string) => {
    discardPendingTake(jobId, resolvePendingTranscription, discardTranscription);
  };

  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={{ paddingTop: insets.top + Spacing.sm, paddingBottom: Spacing.xxxl }}
      style={{ backgroundColor: colors.background }}
    >
      <View style={styles.header}>
        {/* Explicit labels: "Home" alone doesn't say where it goes. */}
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.primary} />
          <Text style={styles.headerButtonText}>Back</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.replace('/journal')}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel="Go to Journal"
        >
          <Text style={styles.headerButtonText}>Home</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.titleSection}>
        <Text style={type.sectionEyebrow}>Background activity</Text>
        <Text style={[type.display, styles.title]}>What&apos;s tending</Text>
      </View>

      <NeedsYouSection ref={needsYouHeadingRef} onLayout={onNeedsYouLayout} onEmptiedAfterAction={onNeedsYouEmptied} />

      <View ref={queueHeadingRef} accessible accessibilityRole="header" style={styles.queueHead}>
        <Text style={[type.title2, { color: colors.textPrimary }]}>{QUEUE_TITLE}</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRail}
      >
        {(Object.keys(STATUS_FILTERS) as StatusFilter[]).map((key) => (
          <FilterChip
            key={`status-${key}`}
            label={STATUS_FILTERS[key].label}
            // One accent: the active chip's primary fill. Inactive dots stay
            // neutral — four legend hues competed with it and with the label.
            tone={colors.textMuted}
            active={statusFilter === key}
            onPress={() => setStatusFilter(key)}
          />
        ))}
      </ScrollView>

      {!hasAnyQueuedJobs(filteredItems) && (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>{empty.title}</Text>
          <Text style={styles.emptyBody}>{empty.body}</Text>
          {/* At most one way forward: widen a filtered view, or go home from an empty screen.
              None while decisions above still need the user (GOO-941). */}
          {empty.action ? (
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              onPress={empty.action === 'journal' ? () => router.replace('/journal') : () => setStatusFilter('all')}
              style={styles.emptyAction}
              accessibilityRole="button"
            >
              <Text style={styles.emptyActionText}>
                {empty.action === 'journal' ? 'Back to journal' : 'Show all'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      <QueueList
        items={filteredItems}
        onRetryPending={onRetryPending}
        onDiscardPending={onDiscardPending}
        onDismissPending={resolvePendingTranscription}
      />
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Spacing.screenHorizontal,
      paddingVertical: Spacing.sm,
    },
    headerButton: {
      paddingVertical: Spacing.xs,
      minWidth: 52,
      minHeight: HitTarget,
      justifyContent: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    headerButtonText: { fontFamily: FontFamilies.sansBold, fontSize: 14, color: colors.primary, fontWeight: '600' },
    titleSection: { paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.md },
    title: { fontSize: 32, marginTop: Spacing.sm },
    queueHead: { paddingHorizontal: Spacing.screenHorizontal + Spacing.xs, paddingBottom: Spacing.md },
    filterRail: {
      paddingHorizontal: Spacing.screenHorizontal,
      paddingBottom: Spacing.md,
      gap: Spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
    },
    emptyState: {
      marginHorizontal: Spacing.xxl,
      marginTop: Spacing.lg,
      marginBottom: Spacing.xl,
      padding: Spacing.xl,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      alignItems: 'center',
    },
    emptyTitle: { fontFamily: FontFamilies.sansBold, fontSize: 18, fontWeight: '600', color: colors.textPrimary, marginBottom: Spacing.xs },
    emptyBody: { fontSize: 13.5, color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
    emptyAction: { marginTop: Spacing.sm, minHeight: HitTarget, paddingHorizontal: Spacing.md, justifyContent: 'center' },
    emptyActionText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.primary },
  });
