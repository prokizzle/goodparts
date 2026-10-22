/**
 * The Day-Zero import's server side (GOO-784, GOO-621; backend decision 017): `import_entries`,
 * and the reads that show an admitted import's progress and its part suggestions (decision 020).
 *
 * Only the import screen calls these, and only after the collection grant check
 * (`services/journalImport/submitJournalImport.ts`). Nothing here shares, exports or links out.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import type { ImportEntriesRequest } from '../services/journalImport/submitJournalImport';
import { JOURNAL_EXPORT_SOURCE_KIND } from '../services/journalImport/importSourceKind';
import type { ImportedEntryState, SuggestionRunState } from '../services/journalImport/importProgress';
import { countKeptSuggestions, mapImportedEntries, mapPartSuggestions, mapSuggestionRun, type PartSuggestion } from './journalImportMapper';
import { IMPORT_CAPS } from '../services/journalImport/importCaps';
import { vaultGet, vaultPost, vaultReadsOn, vaultWritesOn } from '../vault/vaultClient';

/**
 * The journal-export runs' status rows, newest first, for the mapper, which reads the first
 * (GOO-1034). The entries list is not read here: it carries no sealed column.
 */
async function vaultRunRows(): Promise<unknown[]> {
  const { items } = await vaultGet<{ items: unknown[] }>('/part-suggestion-runs', { source_kind: JOURNAL_EXPORT_SOURCE_KIND });
  return items;
}

/**
 * Admits one reviewed import and resolves its batch id. Sent as `expectedUid`, the account the
 * client key was minted for: after a sign-in a retry is refused (`session_mismatch`) rather than
 * landing in another journal (decision 017).
 */
export async function importJournalEntries(request: ImportEntriesRequest): Promise<string> {
  await requireSupabaseSession();
  if (vaultWritesOn()) {
    const { batch_id: batchId } = await vaultPost<{ batch_id: unknown }>('/imports', {
      source_kind: request.sourceKind,
      entries: request.entries,
      client_key: request.clientKey,
    }, request.expectedUid);
    if (typeof batchId !== 'string') throw new Error('import_entries returned no batch id');
    return batchId;
  }
  const { data, error } = await withExpectedCaller(
    supabase.rpc('import_entries', {
      p_source_kind: request.sourceKind,
      p_entries: request.entries,
      p_client_key: request.clientKey,
    }),
    request.expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string') throw new Error('import_entries returned no batch id');
  return data;
}

export interface JournalImportState {
  /** The account's imported entries (one import per account), oldest admitted first. */
  readonly entries: readonly ImportedEntryState[];
  /** The journal-export suggestion batch, or null before the worker has opened one. */
  readonly run: SuggestionRunState | null;
  /** The batch's open suggestions, most confident first. */
  readonly suggestions: readonly PartSuggestion[];
  /** How many of the batch's suggestions the person kept. */
  readonly keptCount: number;
}

export async function loadJournalImportState(): Promise<JournalImportState> {
  await requireSupabaseSession();
  const viaVault = vaultReadsOn();
  const [entries, runRows] = await Promise.all([
    supabase
      .from('entries')
      .select('id,status,created_at')
      .eq('source', 'import')
      .order('created_at', { ascending: true })
      .limit(IMPORT_CAPS.maxEntries),
    viaVault ? vaultRunRows() : readNewestRunRows(),
  ]);
  if (entries.error) throw fromPostgrestError(entries.error);
  const run = mapSuggestionRun(runRows);
  if (!run) return { entries: mapImportedEntries(entries.data), run: null, suggestions: [], keptCount: 0 };

  const suggestionRows = viaVault
    ? (await vaultGet<{ items: unknown[] }>('/part-suggestions', { run_id: run.runId })).items
    : await readSuggestionRows(run.runId);
  return {
    entries: mapImportedEntries(entries.data),
    run,
    suggestions: mapPartSuggestions(suggestionRows),
    keptCount: countKeptSuggestions(suggestionRows),
  };
}

async function readNewestRunRows(): Promise<unknown[]> {
  const { data, error } = await supabase
    .from('part_suggestion_run_status')
    .select('run_id,state,entry_count,open_count,created_at,dismissed_at')
    .eq('source_kind', JOURNAL_EXPORT_SOURCE_KIND)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw fromPostgrestError(error);
  return data;
}

async function readSuggestionRows(runId: string): Promise<unknown[]> {
  const { data, error } = await supabase
    .from('part_suggestions')
    .select('id,run_id,name,role_category,description,evidence,existing_part_id,status')
    .eq('run_id', runId)
    .in('status', ['open', 'confirmed'])
    .order('confidence', { ascending: false });
  if (error) throw fromPostgrestError(error);
  return data;
}
