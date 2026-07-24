import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget } from '../../design-tokens/spacing';
import { SurfaceCard } from '../primitives';
import { formatRecordingDuration } from '../../services/recordingFlowMessages';
import { formatEntryDate } from './journalEntrySelectors';
import type { PendingTranscription } from '../../store/journalStore';

interface PendingEntryCardProps {
  pending: PendingTranscription;
  /** Re-enqueue the same on-disk WAV (failed card only). */
  onRetry: () => void;
  /** Delete the WAV + drop the card (failed card only). */
  onDiscard: () => void;
}

/**
 * The optimistic feed card for a take whose transcription is still running in
 * the background (`status: 'transcribing'`, spinner + duration + timestamp) or
 * has errored (`status: 'failed'`, "Couldn't transcribe" + Retry/Discard). A
 * successful transcription is REMOVED and replaced by the real entry — this card
 * never shows a "done" state. Colors come from `useTheme` so dark mode applies.
 */
export function PendingEntryCard({ pending, onRetry, onDiscard }: PendingEntryCardProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const fmt = formatEntryDate(new Date(pending.createdAt));
  const durationLabel = formatRecordingDuration(pending.durationSec);
  const isFailed = pending.status === 'failed';
  const isOffline = pending.status === 'offline';
  const badgeColor = isFailed ? colors.error : colors.accent;
  const badgeLabel = isFailed ? 'Failed' : isOffline ? 'Waiting' : 'Transcribing';

  return (
    <SurfaceCard elevated={false} style={styles.card}>
      <View style={styles.metaRow}>
        <Text style={styles.meta}>
          {fmt.date} · {fmt.time} · {durationLabel}
        </Text>
        <View style={[styles.badge, { backgroundColor: badgeColor + '22' }]}>
          <Text style={[styles.badgeText, { color: badgeColor }]}>
            {badgeLabel}
          </Text>
        </View>
      </View>

      {isFailed ? (
        <>
          <Text style={styles.failedTitle}>Couldn't finish this entry</Text>
          <Text style={styles.failedSub} numberOfLines={2}>
            {pending.error ?? 'Something went wrong. Your recording is safe — try again.'}
          </Text>
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={onRetry}
              activeOpacity={0.74}
              accessibilityRole="button"
              accessibilityLabel="Retry transcription"
              style={[styles.action, { backgroundColor: colors.accent }]}
            >
              <Text style={[styles.actionText, { color: colors.textOnPrimary }]}>Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onDiscard}
              activeOpacity={0.74}
              accessibilityRole="button"
              accessibilityLabel="Discard recording"
              style={[styles.action, styles.actionGhost, { borderColor: colors.hairline }]}
            >
              <Text style={[styles.actionText, { color: colors.textSecondary }]}>Discard</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : isOffline ? (
        <Text style={[styles.transcribingText, styles.offlineText]}>
          Saved. We'll transcribe this when you're back online.
        </Text>
      ) : (
        <View style={styles.transcribingRow}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.transcribingText}>Transcribing your entry…</Text>
        </View>
      )}
    </SurfaceCard>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 18,
      marginBottom: 10,
      padding: 15,
      borderRadius: 14,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    meta: {
      flex: 1,
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
    },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    badgeText: {
      fontSize: 10,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    transcribingRow: {
      marginTop: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    transcribingText: {
      fontSize: 15,
      lineHeight: 22,
      color: colors.textPrimary,
    },
    offlineText: {
      marginTop: 12,
    },
    failedTitle: {
      marginTop: 10,
      fontSize: 16,
      fontWeight: '700',
      lineHeight: 21,
      color: colors.textPrimary,
    },
    failedSub: {
      marginTop: 4,
      fontSize: 13.5,
      lineHeight: 19,
      color: colors.textSecondary,
    },
    actionRow: {
      marginTop: 14,
      flexDirection: 'row',
      gap: 10,
    },
    action: {
      minHeight: HitTarget,
      paddingHorizontal: 18,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionGhost: {
      backgroundColor: 'transparent',
      borderWidth: 1,
    },
    actionText: {
      fontSize: 14,
      fontWeight: '700',
    },
  });
