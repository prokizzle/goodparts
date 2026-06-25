import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { JournalEntry } from '../../data/model';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface, SurfaceCard } from '../primitives';
import { formatEntryDate, entrySnippet, statusBadge } from './journalEntrySelectors';

interface JournalEntryCardProps {
  entry: JournalEntry;
  onPress?: () => void;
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
      {entry.title ? (
        <Text style={styles.entryTitle} numberOfLines={1}>
          {entry.title}
        </Text>
      ) : null}
      <Text
        style={entry.title ? styles.entrySnippetSecondary : styles.entrySnippet}
        numberOfLines={entry.title ? 2 : 3}
      >
        {entrySnippet(entry)}
      </Text>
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
      accessibilityLabel={
        entry.title ? `${entry.title}, journal entry from ${fmt.date}` : `Journal entry from ${fmt.date}`
      }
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
  entryTitle: {
    marginTop: 8,
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
    color: Colors.textPrimary,
  },
  entrySnippet: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.textPrimary,
  },
  entrySnippetSecondary: {
    marginTop: 4,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.textSecondary,
  },
});
