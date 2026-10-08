/**
 * How a part's appearance is dated and marked (GOO-784, GOO-621). A part kept from imported past
 * writing links each quote when it is kept, so `entry_parts.created_at` is the day it was kept,
 * not when the words were written. An imported quote is dated as its entry is everywhere else
 * (`entryDisplayDate`: when the writing happened, or "Imported" when the export gave no date) and
 * marked as past writing, and the list orders by when each was written, so kept imports do not
 * read as the newest.
 */
import { isImportedEntry, type WrittenAppearance } from '../../data/entryProvenance';
import { entryDisplayDate, IMPORTED_UNDATED_LABEL } from '../journal/journalEntrySelectors';
import { IMPORT_COPY } from '../journalImport/journalImportCopy';

export type ProvenancedAppearance = WrittenAppearance;

/** The list's order, shared with the appearance read so its limit cuts the same order. */
export { appearancesByWhenWritten } from '../../data/entryProvenance';

export interface AppearanceWhen {
  /** The date to show, or null when there is none. */
  readonly dateLabel: string | null;
  /** True for imported past writing. */
  readonly imported: boolean;
}

export function appearanceWhen(a: ProvenancedAppearance): AppearanceWhen {
  const imported = isImportedEntry(a);
  const { date } = entryDisplayDate({
    source: a.source,
    createdAt: a.createdAt ? new Date(a.createdAt) : undefined,
    occurredAt: a.occurredAt ? new Date(a.occurredAt) : undefined,
  });
  return { dateLabel: date === '' ? null : date, imported };
}

/**
 * The row's spoken "Open the entry from …". An undated import's shown date is the placeholder
 * "Imported", not a date, so it is not read as one: the row says only that it is past writing, as
 * the feed card does (`importedEntryLabel` with no date).
 */
export function appearanceOpenLabel({ dateLabel, imported }: AppearanceWhen): string {
  if (!imported) return `Open the entry from ${dateLabel ?? 'this appearance'}`;
  const past = IMPORT_COPY.importedTag.toLowerCase();
  const date = dateLabel === IMPORTED_UNDATED_LABEL ? null : dateLabel;
  return date ? `Open the entry from ${date}, ${past}` : `Open the entry ${past}`;
}
