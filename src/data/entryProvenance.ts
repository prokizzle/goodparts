/**
 * Lived entries versus imported past writing (GOO-620, decision 017; GOO-784, GOO-621).
 *
 * `entries.source` is `take` for anything the person wrote or spoke in the app and `import` for a
 * row `import_entries` admitted from a journal export. Wherever the app asks "is this account new?"
 * or "how is the person journaling?", only lived entries count: an import is history brought in,
 * not a session. An absent source is a take: older reads never select the column, and never held
 * an import.
 *
 * Pure, so every surface that counts entries can share one definition.
 */

import { timestampMs } from '../supabase/entryFindingsMapper';

/** The server's `entries.source` value for an imported row. */
export const IMPORTED_ENTRY_SOURCE = 'import';

export interface ProvenancedEntry {
  readonly source?: string;
}

/** Takes any row: a shape that never selected `source` is a take. */
export function isImportedEntry(entry: object): boolean {
  return (entry as ProvenancedEntry).source === IMPORTED_ENTRY_SOURCE;
}

/** The entries the person lived in the app, in their original order. */
export function livedEntries<T extends object>(entries: readonly T[]): T[] {
  return entries.filter((entry) => !isImportedEntry(entry));
}

/**
 * A lived take as the server lists it, apart from the feed (GOO-784, GOO-621). Every import is
 * stamped at the moment it is admitted, so one import can fill the whole loaded feed page and push
 * a veteran's takes out of it. Anything that asks "how many takes, and when?" must not read the
 * page alone; the snapshot carries the newest takes by `source = 'take'` for that.
 */
export interface LivedTake {
  readonly id: string;
  readonly createdAt: Date;
}

interface DatedEntry {
  readonly id: string;
  readonly createdAt?: Date;
}

/**
 * Every lived take the app knows of: the page's own and the server's list, once each by id. The
 * page adds takes recorded since the list was read; the list adds takes an import pushed off the
 * page. `serverTakes` null (a failed read) means the page is all there is.
 */
export function knownLivedTakes<T extends DatedEntry>(entries: readonly T[], serverTakes: readonly LivedTake[] | null | undefined): DatedEntry[] {
  const byId = new Map<string, DatedEntry>();
  for (const take of serverTakes ?? []) byId.set(take.id, take);
  for (const entry of livedEntries(entries)) byId.set(entry.id, entry);
  return [...byId.values()];
}

/**
 * A part's appearance as the provenance rules see it (GOO-784, GOO-621): `createdAt` is when the
 * quote was linked, which for imported writing is the day it was kept, so an import is dated by its
 * entry's `occurredAt` instead.
 */
export interface WrittenAppearance {
  readonly createdAt: string | null;
  readonly source?: string;
  readonly occurredAt?: string;
}

/**
 * When the words were written, in ms; null when nothing says or the value cannot be read. The part
 * card dates by it too. Server timestamps carry microseconds, which Hermes parses as NaN, so they
 * are read through `timestampMs`, which truncates to milliseconds.
 */
export function writtenAt(a: WrittenAppearance): number | null {
  return timestampMs(isImportedEntry(a) ? a.occurredAt : a.createdAt);
}

/**
 * Newest written first, undated last, ties in their loaded order. A new array. The part screen
 * orders by this, and the appearance read cuts its limit by it, so the two agree.
 */
export function appearancesByWhenWritten<T extends WrittenAppearance>(appearances: readonly T[]): T[] {
  return appearances
    .map((a, index) => ({ a, index, at: writtenAt(a) }))
    .sort((x, y) => {
      if (x.at === y.at) return x.index - y.index;
      if (x.at === null) return 1;
      if (y.at === null) return -1;
      return y.at - x.at;
    })
    .map(({ a }) => a);
}
