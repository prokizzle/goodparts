import { useRecording } from '../recording/RecordingProvider';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Shadow, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { jobTypeTone } from '../../data/jobTones';
import { JobStateChip } from '../JobStateChip';
import { PendingTakePeek } from '../navigation/PendingTakePeek';
import { pendingPeekContent } from '../navigation/peekSurfaceState';
import { QUEUE_GROUPS, queueRowSub, type ActivityQueueItem } from './activityQueueUtils';

interface QueueListProps {
  items: readonly ActivityQueueItem[];
  onRetryPending: (jobId: string) => void;
  onDiscardPending: (jobId: string) => void;
  onDismissPending: (jobId: string) => void;
}

export function QueueList({ items, onRetryPending, onDiscardPending, onDismissPending }: QueueListProps) {
  const router = useRouter();
  const { reviewCloudConsent } = useRecording();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <>
      {QUEUE_GROUPS.map((group) => {
        const rows = items.filter(group.filter);
        if (rows.length === 0) return null;
        return (
          <View key={group.key} style={styles.group}>
            <View style={styles.sectionHead}>
              <Text style={type.sectionEyebrow}>{group.label}</Text>
            </View>
            <View style={styles.list}>
              {rows.map((item) => {
                if (item.kind === 'pending') {
                  return (
                    <View key={item.key} style={styles.pendingRow}>
                      {/* Discard confirms inside discardPendingTake; no second prompt here. */}
                      <PendingTakePeek
                        content={pendingPeekContent(item.take, 0)}
                        onConsent={reviewCloudConsent}
                        onRetry={onRetryPending}
                        onDiscard={onDiscardPending}
                        onDismiss={onDismissPending}
                      />
                    </View>
                  );
                }
                const { job } = item;
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => router.push({ pathname: '/activity/[id]', params: { id: job.id } })}
                    style={styles.row}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <View style={styles.rowContent}>
                      <View style={[styles.typeIndicator, { backgroundColor: jobTypeTone(colors, job.type) }]} />
                      <View style={styles.rowCopy}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{job.title}</Text>
                        <Text style={styles.rowSub} numberOfLines={1}>{queueRowSub(job)}</Text>
                      </View>
                      <JobStateChip state={job.state} compact />
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );
      })}
    </>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  group: { marginBottom: Spacing.sm },
  sectionHead: { paddingHorizontal: Spacing.xxl, paddingTop: Spacing.md, paddingBottom: Spacing.md },
  list: { paddingHorizontal: Spacing.lg, gap: Spacing.sm },
  row: {
    padding: Spacing.md, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard,
    borderWidth: 0.5, borderColor: colors.hairline,
    ...Shadow.cardSubtle,
  },
  pendingRow: { borderRadius: Radius.lg, overflow: 'hidden' },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowCopy: { flex: 1 },
  typeIndicator: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  // GOO-502: bare fontWeight falls back to the system font; pair with the bold face.
  rowTitle: { fontFamily: FontFamilies.sansBold, fontSize: 14.5, fontWeight: '600', color: colors.textPrimary },
  rowSub: { fontSize: 12.5, color: colors.textMuted, marginTop: Spacing.xs / 2 },
});
