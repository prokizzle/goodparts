import { useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { STATUS_FILTERS, StatusFilter } from '../../src/design-tokens/colors';
import { HitTarget, Radius } from '../../src/design-tokens/spacing';
import { FontFamilies } from '../../src/design-tokens/typography';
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

const makeStatusTones = (
  colors: ReturnType<typeof useTheme>['colors'],
): Record<StatusFilter, string> => ({
  all: colors.primary,
  // GOO-438: stays `accent` deliberately — the tone only paints FilterChip's
  // 6px legend dot, decorative colour-coding next to a textSecondary label
  // that carries the information by itself. Not a text duty.
  processing: colors.accent,
  complete: colors.success,
  failed: colors.error,
});

// Single activity screen: the grouped Working / Waiting / Complete queue. Reached
// from the journal (top-bar button + pipeline banner); job cards open the detail.
// The pipeline-status filter lives here (moved off the journal feed, GOO-310) —
// tracking a job's progress is what it's actually for.
export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const jobs = usePipelineJobs();
  const pending = useJournalStore((s) => s.pendingTranscriptions);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const statusTones = makeStatusTones(colors);
  const items = buildActivityQueueItems(jobs, pending);
  const filteredItems = filterJobsByStatus(items, statusFilter);
  const onRetryPending = (jobId: string) => {
    void retryPendingTake(jobId, retryTranscription, resolvePendingTranscription);
  };
  const onDiscardPending = (jobId: string) => {
    discardPendingTake(jobId, resolvePendingTranscription, discardTranscription);
  };

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 50 }}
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
        <Text style={[type.display, { fontSize: 32, marginTop: 6 }]}>What&apos;s tending</Text>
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
            tone={statusTones[key]}
            active={statusFilter === key}
            onPress={() => setStatusFilter(key)}
          />
        ))}
      </ScrollView>

      {!hasAnyQueuedJobs(filteredItems) && (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>All settled</Text>
          <Text style={styles.emptyBody}>
            {statusFilter === 'all'
              ? 'Nothing is being processed and no entries have completed today.'
              : 'Nothing here right now. Try another filter.'}
          </Text>
        </View>
      )}

      <QueueList
        items={filteredItems}
        onRetryPending={onRetryPending}
        onDiscardPending={onDiscardPending}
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
      paddingHorizontal: 20,
      paddingVertical: 8,
    },
    headerButton: {
      paddingVertical: 4,
      minWidth: 52,
      minHeight: HitTarget,
      justifyContent: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    headerButtonText: { fontFamily: FontFamilies.sansBold, fontSize: 14, color: colors.primary, fontWeight: '600' },
    titleSection: { paddingHorizontal: 24, paddingBottom: 14 },
    filterRail: {
      paddingHorizontal: 20,
      paddingBottom: 12,
      gap: 8,
      flexDirection: 'row',
      alignItems: 'center',
    },
    emptyState: {
      marginHorizontal: 24,
      marginTop: 16,
      marginBottom: 20,
      padding: 20,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      alignItems: 'center',
    },
    emptyTitle: { fontFamily: FontFamilies.sansBold, fontSize: 18, fontWeight: '600', color: colors.textPrimary, marginBottom: 6 },
    emptyBody: { fontSize: 13.5, color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  });
