import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { JournalEntry } from '../../data/model';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface, SurfaceCard } from '../GoodPartsPrimitives';

interface JournalEntryCardProps {
  entry: JournalEntry;
  onPress?: () => void;
}

function formatEntryDate(date?: Date): { date: string; time: string } {
  if (!date) return { date: '', time: '' };
  return {
    date: date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
  };
}

function entrySnippet(entry: JournalEntry): string {
  const text = entry.analysis?.summary ?? entry.transcript;
  return text.length > 120 ? text.slice(0, 120) + '...' : text;
}

function statusBadge(status: string): { label: string; color: string } {
  if (status === 'enriched') return { label: 'Complete', color: Colors.success };
  if (status === 'failed') return { label: 'Failed', color: Colors.error };
  return { label: 'Processing', color: Colors.accent };
}

export function JournalEntryCard({ entry, onPress }: JournalEntryCardProps) {
  const fmt = formatEntryDate(entry.createdAt);
  const badge = statusBadge(entry.status);
  const body = (
    <>
      <View style={styles.entryMetaRow}>
        <Text style={styles.entryMeta}>{fmt.date} · {fmt.time}</Text>
        <View style={[styles.statusBadge, { backgroundColor: badge.color + '22' }]}>
          <Text style={[styles.statusBadgeText, { color: badge.color }]}>{badge.label}</Text>
        </View>
        {onPress && <GoodPartsIcon name="chevronRight" size={15} color={Colors.textMuted} />}
      </View>
      <Text style={styles.entrySnippet}>{entrySnippet(entry)}</Text>
    </>
  );

  if (!onPress) {
    return (
      <SurfaceCard elevated={false} style={styles.entryCard}>
        {body}
      </SurfaceCard>
    );
  }

  return (
    <PressableSurface
      onPress={onPress}
      elevated={false}
      style={styles.entryCard}
      accessibilityLabel={`Journal entry from ${fmt.date}`}
    >
      {body}
    </PressableSurface>
  );
}

const styles = StyleSheet.create({
  entryCard: {
    marginHorizontal: 18,
    marginBottom: 10,
    padding: 15,
    borderRadius: 14,
  },
  entryMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  entryMeta: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.textMuted,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  entrySnippet: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.textPrimary,
  },
});
