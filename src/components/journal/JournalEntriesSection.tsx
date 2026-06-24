import { JournalEntry } from '../../data/model';
import { EmptyPrompt, SectionHead } from '../primitives';
import { JournalDayHeader } from './JournalDayHeader';
import { JournalEntryCard } from './JournalEntryCard';
import { JournalFilterRail } from './JournalFilterRail';
import { JournalFilter } from './types';
import { filterEntries, formatDayHeaderTitle } from './journalSelectors';

interface JournalEntriesSectionProps {
  entries: JournalEntry[];
  filter: JournalFilter;
  onFilterChange: (filter: JournalFilter) => void;
  onEmptyPress: () => void;
  onOpenEntry: (id: string) => void;
}

export function JournalEntriesSection({
  entries,
  filter,
  onFilterChange,
  onEmptyPress,
  onOpenEntry,
}: JournalEntriesSectionProps) {
  const filtered = filterEntries(entries, filter);
  return (
    <>
      <SectionHead title="Your journal" />
      <JournalFilterRail activeFilter={filter} onChange={onFilterChange} />
      {filtered.length === 0 ? (
        <EmptyPrompt text="Nothing here yet. Speak when you're ready." onPress={onEmptyPress} />
      ) : (
        <>
          <JournalDayHeader title={formatDayHeaderTitle(filter)} count={filtered.length} />
          {filtered.slice(0, 5).map((entry) => (
            <JournalEntryCard key={entry.id} entry={entry} onPress={() => onOpenEntry(entry.id)} />
          ))}
        </>
      )}
    </>
  );
}
