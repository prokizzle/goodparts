import { View, StyleSheet } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import type { JournalEntry } from '../../data/model';
import type { JournalFeedItem } from './journalFeedItems';
import { JournalEntryCard } from './JournalEntryCard';
import { ProcessingEntryCard } from '../ProcessingEntryCard';

interface JournalFeedRowProps {
  item: JournalFeedItem<JournalEntry>;
  onOpenEntry: (id: string) => void;
}

/**
 * Renders one feed row in whichever state it is currently in. Both states are the
 * SAME position in the list, which is the whole point: an entry is born at the top
 * of the feed and stays there while it processes, instead of teleporting between a
 * header section and the feed.
 *
 * A take that is still transcribing has no row here at all — it lives in the app
 * top bar's peek region, where it is visible from every tab.
 */
export function JournalFeedRow({ item, onOpenEntry }: JournalFeedRowProps) {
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
  // ProcessingEntryCard carries no padding or margin of its own, so it gets both
  // here. JournalEntryCard already self-pads.
  row: { paddingHorizontal: Spacing.xl, marginBottom: Spacing.md },
});
