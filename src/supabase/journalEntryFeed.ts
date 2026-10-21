/** Entry feed reads and reanalysis, separate from the submission and audio-storage adapter. */
import { supabase, requireSupabaseSession } from './config';
import { isMissingDeleteStampColumnError, isMissingLetterColumnError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import { rowToEntry, type EntryRow } from './mappers';
import type { JournalEntry } from '../data/model';
import type { LivedTake } from '../data/entryProvenance';
import { createdCursorBefore, isVaultNotFound, vaultGet, vaultLimit, vaultList, vaultReadsOn } from '../vault/vaultClient';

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

// entry_parts(parts(...)) embeds each entry's part roles so the role filter pills
// can match paged-in entries (GOO-311). supabase-js infers the to-one `parts`
// embed as an array; PostgREST returns a single object at runtime (entry_parts →
// parts is many-to-one), which EntryRow models — hence the cast-through-unknown.
// subject_kind/subject_id (GOO-375, 2026-08) predate the letter columns, so the fallback reads
// them too. Home retires the day's part or person card answered today from them (GOO-910).
// occurred_at/source (GOO-620, 2026-09) predate the letter columns too; the Insights tab counts
// enriched takes by their effective day from them (GOO-1007).
// client_submit_key/audio_object_key (2026-07) predate the letter columns too; a confirmed delete
// links a held take to its entry by them (entryDeleteTakeLink, GOO-1040).
const LEGACY_ENTRIES_SELECT =
  'id,transcript,cleaned_transcript,status,analysis_error,title,mood_primary,themes,summary,reflection,created_at,updated_at,occurred_at,source,subject_kind,subject_id,client_submit_key,audio_object_key,entry_parts(parts(role_category,name))';
/** The unsent letter's addressee (GOO-787), so the feed and entry detail can show it. */
const LETTER_ENTRIES_SELECT = `${LEGACY_ENTRIES_SELECT},letter_kind,letter_part_id,letter_person_id,letter_addressee_name`;
/**
 * The delete stamp (GOO-1040): a delete answered 'kept' leaves it, and the entry screen offers that
 * delete again once no withdrawal stands, whatever the frozen status reads (entryDeleteParked).
 * RLS limits the read to this account's own entries.
 */
const ENTRIES_SELECT = `${LETTER_ENTRIES_SELECT},deleting_at`;

type EntriesSelect = (columns: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;

/** The read to try next after `error`, or null when the error is not one a narrower read avoids. */
function narrowerSelect(columns: string, error: unknown): string | null {
  if (columns === ENTRIES_SELECT && isMissingDeleteStampColumnError(error)) return LETTER_ENTRIES_SELECT;
  if (columns !== LEGACY_ENTRIES_SELECT && isMissingLetterColumnError(error)) return LEGACY_ENTRIES_SELECT;
  return null;
}

/**
 * Reads entries with the letter columns and the delete stamp, stepping down only while the
 * database has not run the migration adding one (isMissingDeleteStampColumnError, then
 * isMissingLetterColumnError): the journal still loads, with no stamp or letter shown. Every other
 * error surfaces.
 */
async function selectWithLetterFallback(select: EntriesSelect): Promise<unknown> {
  let columns: string | null = ENTRIES_SELECT;
  for (;;) {
    const { data, error } = await select(columns);
    if (!error) return data;
    columns = narrowerSelect(columns, error);
    if (columns === null) throw fromPostgrestError(error);
  }
}

async function selectEntriesWithLetterFallback(select: EntriesSelect): Promise<JournalEntry[]> {
  return ((await selectWithLetterFallback(select)) as unknown as EntryRow[]).map(rowToEntry);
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
  if (vaultReadsOn()) {
    const vaultRow = await loadEntryRowFromVault(entryId);
    return vaultRow ? rowToEntry(vaultRow) : null;
  }
  const row = await selectWithLetterFallback((columns) =>
    supabase.from('entries').select(columns).eq('id', entryId).maybeSingle(),
  );
  return row ? rowToEntry(row as unknown as EntryRow) : null;
}

export async function loadEntries(limit = 50): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return loadFeedFromVault(limit);
  return selectEntriesWithLetterFallback((columns) =>
    supabase
      .from('entries')
      .select(columns)
      .order('created_at', { ascending: false })
      .limit(limit),
  );
}

/** Next page for the feed's infinite scroll: entries strictly older than the
 *  cursor (the last loaded entry's created_at ISO string), newest-first. Cursor
 *  paging is insert-safe — a new entry added while scrolling can't shift the
 *  window the way an offset would. */
export async function loadMoreEntries(beforeCreatedAt: string, limit = 20): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return loadFeedFromVault(limit, createdCursorBefore(beforeCreatedAt));
  return selectEntriesWithLetterFallback((columns) =>
    supabase
      .from('entries')
      .select(columns)
      .lt('created_at', beforeCreatedAt)
      .order('created_at', { ascending: false })
      .limit(limit),
  );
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
 * The PostgREST `or` filter for entries written inside `range`: a take by `created_at`, an import by
 * `occurred_at`, when its words were written (GOO-620). Each branch names its source: an import's
 * `created_at` is its admission, so one bulk import admitted inside the range would otherwise fill
 * the limit with rows pickAgoEcho then drops, and the take in the range would never be read.
 * `source` is `not null default 'take'`. Timestamps are quoted, since an unquoted value in a logic
 * tree may not hold a comma or a parenthesis.
 */
export function writtenInFilter({ from, to }: WrittenRange): string {
  const a = JSON.stringify(from.toISOString());
  const b = JSON.stringify(to.toISOString());
  return `and(source.eq.take,created_at.gte.${a},created_at.lt.${b}),`
    + `and(source.eq.import,occurred_at.gte.${a},occurred_at.lt.${b})`;
}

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
    vaultReadsOn()
      // One page: the route takes no cursor, and the card reads WRITTEN_IN_LIMIT candidates at most.
      ? vaultGet<{ items: EntryRow[] }>('/entries/written', { from: range.from.toISOString(), to: range.to.toISOString(), limit: vaultLimit(limit) })
          .then((answer) => answer.items.map(rowToEntry))
      : selectEntriesWithLetterFallback((columns) =>
      supabase
        .from('entries')
        .select(columns)
        .or(writtenInFilter(range))
        .eq('status', 'enriched')
        .order('created_at', { ascending: false })
        .limit(limit),
      )));
  const byId = new Map(pages.flat().map((entry) => [entry.id, entry]));
  return [...byId.values()];
}
