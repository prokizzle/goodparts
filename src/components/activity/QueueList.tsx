import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { JOB_TYPES } from '../../data/pipeline';
import { JobStateChip } from '../JobStateChip';
import { PendingTakePeek } from '../navigation/PendingTakePeek';
import { pendingPeekContent } from '../navigation/peekSurfaceState';
import { QUEUE_GROUPS, queueRowSub, type ActivityQueueItem } from './activityQueueUtils';

interface QueueListProps {
  items: readonly ActivityQueueItem[];
  onRetryPending: (jobId: string) => void;
  onDiscardPending: (jobId: string) => void;
}

export function QueueList({ items, onRetryPending, onDiscardPending }: QueueListProps) {
  const router = useRouter();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <>
      {QUEUE_GROUPS.map((group) => {
        const rows = items.filter(group.filter);
        if (rows.length === 0) return null;
        return (
          <View key={group.key} style={{ marginBottom: 6 }}>
            <View style={styles.sectionHead}>
              <Text style={type.sectionEyebrow}>{group.label}</Text>
            </View>
            <View style={styles.list}>
              {rows.map((item) => {
                if (item.kind === 'pending') {
                  return (
                    <View key={item.key} style={styles.pendingRow}>
                      <PendingTakePeek
                        content={pendingPeekContent(item.take, 0)}
                        onRetry={onRetryPending}
                        onDiscard={onDiscardPending}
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
                      <View style={[styles.typeIndicator, { backgroundColor: JOB_TYPES[job.type].tone }]} />
                      <View style={{ flex: 1 }}>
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
  sectionHead: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 10 },
  list: { paddingHorizontal: 18, gap: 9 },
  row: {
    padding: 14, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard,
    borderWidth: 0.5, borderColor: colors.hairline,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2,
  },
  pendingRow: { borderRadius: Radius.lg, overflow: 'hidden' },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  typeIndicator: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  // GOO-502: bare fontWeight falls back to the system font; pair with the bold face.
  rowTitle: { fontFamily: FontFamilies.sansBold, fontSize: 14.5, fontWeight: '600', color: colors.textPrimary },
  rowSub: { fontSize: 12.5, color: colors.textMuted, marginTop: 2 },
});
