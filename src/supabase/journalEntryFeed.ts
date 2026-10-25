/**
 * Entry feed reads and reanalysis, separate from the submission and audio-storage adapter. Every
 * read of an entry's content goes through the vault (GOO-1034 PR4); the PostgREST select it
 * replaced, with its fallbacks for databases older than the letter and delete-stamp columns, is
 * gone. Only `loadLivedTakes`, which reads ids and times, still reads the table directly.
 */
import { supabase, requireSupabaseSession } from './config';
import { fromPostgrestError } from '../utils/errors';
import { rowToEntry, type EntryRow } from './mappers';
import type { JournalEntry } from '../data/model';
import type { LivedTake } from '../data/entryProvenance';
import { createdCursorBefore, isVaultNotFound, vaultGet, vaultLimit, vaultList } from '../vault/vaultClient';

/**
 * One entry's row as the vault returns it (GOO-1034), opened: the same columns the feed select
 * reads, so `rowToEntry` maps it. Null for an entry the vault does not have for this account.
 */
export async function loadEntryRowFromVault(entryId: string): Promise<EntryRow | null> {
  try {
    return (await vaultGet<{ entry: EntryRow }>(`/entries/${entryId}`)).entry;
  } catch (error) {
    if (isVaultNotFound(error)) return null;
    throw error;
  }
}

/**
 * The feed from the vault, newest first, from `cursor` (null: the top), every page up to `limit`:
 * a refresh asks for as many rows as the user has scrolled plus the probe row, which can be more
 * than the vault's page (vaultList).
 */
async function loadFeedFromVault(limit: number, cursor: string | null = null): Promise<JournalEntry[]> {
  return (await vaultList<EntryRow>('/entries', limit, cursor)).map(rowToEntry);
}

/** entries.id is a uuid; anything else is not an entry, and Postgres would answer it with 22P02. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One entry by id, with the feed's columns and mapping (GOO-1047): entry detail opens any of the
 * account's entries, not only the ones the feed has paged in. Null when no row comes back, which
 * under RLS means deleted or another account's, and for an id that is not a uuid. A failed read
 * throws, so the screen offers retry rather than "not found".
 */
export async function loadEntry(entryId: string): Promise<JournalEntry | null> {
  if (!UUID.test(entryId)) return null;
  await requireSupabaseSession();
  const row = await loadEntryRowFromVault(entryId);
  return row ? rowToEntry(row) : null;
}

export async function loadEntries(limit = 50): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  return loadFeedFromVault(limit);
}

/** Next page for the feed's infinite scroll: entries strictly older than the
 *  cursor (the last loaded entry's created_at ISO string), newest-first. Cursor
 *  paging is insert-safe — a new entry added while scrolling can't shift the
 *  window the way an offset would. */
export async function loadMoreEntries(beforeCreatedAt: string, limit = 20): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  return loadFeedFromVault(limit, createdCursorBefore(beforeCreatedAt));
}

/**
 * The newest lived takes (`source = 'take'`), apart from the feed: an import's rows are stamped at
 * admission and can fill the feed's first page, so the streak and the first-session hook read the
 * account's takes from here rather than from the page (GOO-784, GOO-621).
 */
export async function loadLivedTakes(limit: number): Promise<LivedTake[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entries')
    .select('id,created_at')
    .eq('source', 'take')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return ((data ?? []) as { id: string; created_at: string }[]).map((row) => ({ id: row.id, createdAt: new Date(row.created_at) }));
}

/** Re-run the pipeline for an existing entry (resets status + re-enqueues, server-side). */
export async function reanalyzeEntry(entryId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('reanalyze_entry', { p_entry_id: entryId });
  if (error) throw fromPostgrestError(error);
}

/** A written-at range, from one local midnight to another, as home's Ago card reads them. */
export interface WrittenRange {
  from: Date;
  to: Date;
}

/** Candidates read per range. The card shows one; this bounds a heavy month without a cursor. */
export const WRITTEN_IN_LIMIT = 20;

/**
 * Finished entries written inside any of `ranges`, apart from the feed (GOO-766): the feed pages
 * newest-first, so an entry a month or a year old is rarely loaded. One read per range, so a busy
 * month cannot crowd a year-old entry out of the limit. A row two ranges return comes back once.
 */
export async function loadEntriesWrittenIn(
  ranges: readonly WrittenRange[],
  limit = WRITTEN_IN_LIMIT,
): Promise<JournalEntry[]> {
  if (ranges.length === 0) return [];
  await requireSupabaseSession();
  const pages = await Promise.all(ranges.map((range) =>
    // One page: the route takes no cursor, and the card reads WRITTEN_IN_LIMIT candidates at most.
    vaultGet<{ items: EntryRow[] }>('/entries/written', { from: range.from.toISOString(), to: range.to.toISOString(), limit: vaultLimit(limit) })
      .then((answer) => answer.items.map(rowToEntry))));
  const byId = new Map(pages.flat().map((entry) => [entry.id, entry]));
  return [...byId.values()];
}
