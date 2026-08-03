import { View, StyleSheet } from 'react-native';
import type { JournalEntry } from '../../data/model';
import type { JournalFeedItem } from './journalFeedItems';
import { JournalEntryCard } from './JournalEntryCard';
import { PendingEntryCard } from './PendingEntryCard';
import { ProcessingEntryCard } from '../ProcessingEntryCard';

interface JournalFeedRowProps {
  item: JournalFeedItem<JournalEntry>;
  onOpenEntry: (id: string) => void;
  onRetryPending: (jobId: string) => void;
  onDiscardPending: (jobId: string) => void;
}

/**
 * Renders one feed row in whichever state it is currently in. The three states
 * are the SAME position in the list, which is the whole point: an entry is born
 * at the top of the feed and stays there while it transcribes and processes,
 * instead of teleporting between a header section and the feed.
 */
export function JournalFeedRow({
  item,
  onOpenEntry,
  onRetryPending,
  onDiscardPending,
}: JournalFeedRowProps) {
  if (item.kind === 'pending') {
    return (
      <PendingEntryCard
        pending={item.value}
        onRetry={() => onRetryPending(item.value.jobId)}
        onDiscard={() => onDiscardPending(item.value.jobId)}
      />
    );
  }
  if (item.job) {
    return (
      <View style={styles.row}>
        <ProcessingEntryCard job={item.job} />
      </View>
    );
  }
  return <JournalEntryCard entry={item.value} onPress={() => onOpenEntry(item.value.id)} />;
}

const styles = StyleSheet.create({
  // ProcessingEntryCard carries no padding or margin of its own, so it gets
  // both here. PendingEntryCard and JournalEntryCard already self-pad.
  row: { paddingHorizontal: 18, marginBottom: 10 },
});
