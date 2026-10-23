/** Reading parts, people, and where each appeared. Import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { fromPostgrestError } from '../utils/errors';
import {
  rowToPart,
  rowToMention,
  type PartRow,
  type PersonRow,
} from './mappers';
import type { Part, Mention } from '../data/model';
import { appearancesByWhenWritten, IMPORTED_ENTRY_SOURCE } from '../data/entryProvenance';
import { rowToEntryFindings, type EntryFindings, type EntryFindingsRow } from './entryFindingsMapper';
import { isVaultNotFound, vaultGet, vaultLimit, vaultList, vaultReadsOn } from '../vault/vaultClient';

/** One entry's detail from the vault, or null for a 404: its parts and people ride along as rows. */
async function vaultEntryDetail(entryId: string): Promise<EntryDetailRows | null> {
  try {
    return (await vaultGet<{ entry: EntryDetailRows }>(`/entries/${entryId}`)).entry;
  } catch (error) {
    if (isVaultNotFound(error)) return null;
    throw error;
  }
}

interface EntryDetailRows {
  part_rows?: EntryPartRow[] | null;
  person_rows?: EntryPersonRow[] | null;
}

/** The vault's one row by id, mapped, or null for a 404 (the direct read's maybeSingle null). */
async function vaultOne<R, T>(path: string, key: string, map: (row: R) => T): Promise<T | null> {
  let answer: Record<string, R | undefined>;
  try {
    answer = await vaultGet<Record<string, R | undefined>>(path);
  } catch (error) {
    if (isVaultNotFound(error)) return null;
    throw error;
  }
  const row = answer[key];
  return row === undefined || row === null ? null : map(row);
}

export { loadInsight, loadInsights, markInsightRead } from './journalInsights';

const PART_COLUMNS =
  'id,name,canonical_name,role_category,description,summary,frequency,color,first_seen,last_seen';
const PERSON_COLUMNS =
  'id,name,canonical_name,relationship,kind,valence,frequency,summary,first_mentioned,last_mentioned';

export async function loadParts(limit = 200): Promise<Part[]> {
  await requireSupabaseSession();
  // Every page up to the limit (vaultList): the merge picker asks for 500, five of the vault's pages.
  if (vaultReadsOn()) return (await vaultList<PartRow>('/parts', limit)).map(rowToPart);
  const { data, error } = await supabase
    .from('parts')
    .select(PART_COLUMNS)
    .order('frequency', { ascending: false })
    // A tiebreak, so equal frequencies come back in one order every time (GOO-910).
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as PartRow[]).map(rowToPart);
}

export async function loadMentions(limit = 200): Promise<Mention[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return (await vaultList<PersonRow>('/persons', limit)).map(rowToMention);
  // The status rides along for fromPostgrestError's all-empty case (goodparts-5z5).
  const { data, error, status } = await supabase
    .from('persons')
    .select(PERSON_COLUMNS)
    .order('frequency', { ascending: false })
    // A tiebreak, so equal frequencies come back in one order every time (GOO-910).
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw fromPostgrestError(error, status);
  return (data as PersonRow[]).map(rowToMention);
}

/** The per-entry parts (entry_parts join rows) for a single entry. */
export async function loadEntryParts(
  entryId: string,
): Promise<
  { partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }[]
> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return entryPartsFromRows((await vaultEntryDetail(entryId))?.part_rows ?? []);
  const { data, error } = await supabase
    .from('entry_parts')
    .select('part_id,name,role_category,quote,sentiment')
    .eq('entry_id', entryId);
  if (error) throw fromPostgrestError(error);
  return entryPartsFromRows(data as EntryPartRow[]);
}

interface EntryPartRow {
  part_id: string | null;
  name: string;
  role_category: string;
  quote: string | null;
  sentiment: number | null;
}

function entryPartsFromRows(rows: EntryPartRow[]) {
  return rows
    // Drop rows whose part wasn't resolved rather than fabricating an empty id.
    .filter((r): r is EntryPartRow & { part_id: string } => r.part_id != null)
    .map((r) => ({
      partId: r.part_id,
      name: r.name,
      roleCategory: (r.role_category || 'unknown').toLowerCase(),
      quote: r.quote ?? null,
      sentiment: typeof r.sentiment === 'number' ? r.sentiment : null,
    }));
}

/**
 * The per-entry persons/places mentioned (entry_persons join rows) for one entry.
 *
 * The name is read from the joined `persons` row, NOT from `entry_persons.name` (GOO-372).
 * Both columns hold a name and only one of them owns it: `rename_person` updates `persons`,
 * so a mention renamed after the entry was analysed kept rendering its old spelling here —
 * the "I renamed Kora to Cora and it still says Kora" report.
 *
 * Preferring the join rather than cascading the rename into `entry_persons` is deliberate.
 * A cascade fixes the rows it reaches at the moment it runs; reading through to the owner
 * cannot drift at all, needs no backfill, and repairs every rename already made.
 *
 * The row's own name stays as the fallback, and is not dead code: `person_id` is nullable
 * for a mention the pipeline detected but never reconciled to a person, and that row's name
 * is the only name it has.
 */
export async function loadEntryPersons(
  entryId: string,
): Promise<{ personId: string | null; name: string; context: string | null }[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return entryPersonsFromRows((await vaultEntryDetail(entryId))?.person_rows ?? []);
  const { data, error } = await supabase
    .from('entry_persons')
    .select('person_id,name,context,persons(name)')
    .eq('entry_id', entryId);
  if (error) throw fromPostgrestError(error);
  return entryPersonsFromRows(data as EntryPersonRow[]);
}

interface EntryPersonRow {
  person_id: string | null;
  name: string;
  context: string | null;
  // PostgREST returns an embedded to-one relation as an object, but types it as an
  // array under some generation paths; accept both rather than trusting one shape.
  persons: { name: string | null } | { name: string | null }[] | null;
}

function entryPersonsFromRows(rows: EntryPersonRow[]) {
  return rows.map((r) => {
    const joined = Array.isArray(r.persons) ? r.persons[0] : r.persons;
    return {
      personId: r.person_id,
      name: joined?.name ?? r.name,
      context: r.context ?? null,
    };
  });
}

/**
 * What one entry found, in one request: its parts and people with when each was first seen, the
 * active insights that cite it, its reflection and subject (GOO-911, decision 033). Home's entry
 * completion card reads this rather than the store, whose parts and mentions are only the top 20
 * by frequency, so a part this entry created is usually missing from them. Null when the entry is
 * gone (deleted, or another account's).
 */
const ENTRY_FINDINGS_SELECT = [
  'id,created_at,occurred_at,source,reflection,subject_kind,subject_id',
  'entry_parts(part_id,parts(name,first_seen))',
  'entry_persons(person_id,persons(name,first_mentioned))',
  'insight_entries(insights(id,expires_at))',
].join(',');

export async function loadEntryFindings(entryId: string): Promise<EntryFindings | null> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    return vaultOne(`/entries/${entryId}/findings`, 'entry', (row: EntryFindingsRow) => rowToEntryFindings(row));
  }
  const { data, error } = await supabase
    .from('entries')
    .select(ENTRY_FINDINGS_SELECT)
    .eq('id', entryId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return data ? rowToEntryFindings(data as unknown as EntryFindingsRow) : null;
}

/**
 * Most recent entries where a given part surfaced (reverse entry_parts lookup).
 *
 * `stance` (GOO-377) is how the user was relating to the part in that entry, and is
 * carried through RAW as `string | null`: it is not narrowed to the five-value
 * vocabulary here, and it is not coerced here either. `partStanceLabel` — which is
 * held at 100% coverage, unlike this file — is the single place a value becomes
 * displayable, so an unrecognised one degrades in exactly one place. It is nullable
 * for almost every row that exists: the column post-dates them and is never
 * back-filled.
 *
 * Selecting the column requires the migration that adds it (feeling-mindful-supabase)
 * to be live — PostgREST 42703s the whole select on an unknown column, which the
 * store turns into an empty appearance list, so the DB change must ship first.
 * It has: feeling-mindful-supabase#127 merged and `entry_parts.stance` is present in
 * production, verified before this file started selecting it. There is deliberately no
 * retry-without-stance fallback — the ordering constraint is real but already met, and
 * a compensating path for a state that no longer exists would be a branch nothing can
 * reach, in a repo whose coverage gate is 100% on branches.
 */
export async function loadPartAppearances(
  partId: string,
  limit = 100,
): Promise<PartAppearanceRow[]> {
  await requireSupabaseSession();
  // The screen orders by when the words were written (GOO-784, GOO-621): a take by its link's
  // created_at, an import by its entry's occurred_at, because a part kept from imported writing
  // links it with today's created_at. One query cannot order by that mixed key, so lived takes and
  // imports are read apart, each in its own writing order and limit, and merged: the newest
  // `limit` of the two lists together are the newest `limit` overall, so a part's many kept
  // imports never push newer lived appearances out of "the 100 most recent".
  const [lived, imported] = await Promise.all([
    readAppearances(partId, limit, 'lived'),
    readAppearances(partId, limit, 'imported'),
  ]);
  return appearancesByWhenWritten([...lived, ...imported]).slice(0, limit);
}

// `entries!inner` so the source filter narrows the links, not just the embedded entry.
const APPEARANCE_SELECT = 'entry_id,quote,sentiment,stance,created_at,entries!inner(source,occurred_at)';

async function readAppearances(
  partId: string,
  limit: number,
  provenance: 'lived' | 'imported',
): Promise<PartAppearanceRow[]> {
  if (vaultReadsOn()) {
    const { items } = await vaultGet<{ items: RawAppearanceRow[] }>(`/parts/${partId}/appearances`, {
      provenance,
      limit: vaultLimit(limit),
    });
    return appearancesFromRows(items);
  }
  const query = supabase.from('entry_parts').select(APPEARANCE_SELECT).eq('part_id', partId);
  const ordered =
    provenance === 'lived'
      ? query
          .neq('entries.source', IMPORTED_ENTRY_SOURCE)
          // nullsFirst:false — Postgres puts NULLs first on DESC by default.
          .order('created_at', { ascending: false, nullsFirst: false })
      : query
          .eq('entries.source', IMPORTED_ENTRY_SOURCE)
          // Ordered by the parent's to-one embed, before the limit: an undated import goes last.
          .order('entries(occurred_at)', { ascending: false, nullsFirst: false });
  // Bound the result — a frequent part could otherwise pull thousands of rows
  // into a non-virtualized ScrollView.
  const { data, error } = await ordered.limit(limit);
  if (error) throw fromPostgrestError(error);
  return appearancesFromRows(data as RawAppearanceRow[]);
}

function appearancesFromRows(rows: RawAppearanceRow[]): PartAppearanceRow[] {
  return rows
    .filter((r): r is RawAppearanceRow & { entry_id: string } => r.entry_id != null)
    .map((r) => ({
      entryId: r.entry_id,
      quote: r.quote ?? null,
      sentiment: typeof r.sentiment === 'number' ? r.sentiment : null,
      // Raw, uncoerced: `partStanceLabel` is the one place an unrecognised value
      // is dropped, so there is one rule and no chance of two disagreeing.
      stance: typeof r.stance === 'string' ? r.stance : null,
      createdAt: r.created_at ?? null,
      ...(r.entries?.source ? { source: r.entries.source } : {}),
      ...(r.entries?.occurred_at ? { occurredAt: r.entries.occurred_at } : {}),
    }));
}

/** One appearance of a part; `source` and `occurredAt` come from the entry when it has them. */
export interface PartAppearanceRow {
  entryId: string;
  quote: string | null;
  sentiment: number | null;
  stance: string | null;
  createdAt: string | null;
  /** `entries.source`: 'import' for imported past writing. */
  source?: string;
  /** `entries.occurred_at`: when imported writing says it happened. */
  occurredAt?: string;
}

interface RawAppearanceRow {
  entry_id: string | null;
  quote: string | null;
  sentiment: number | null;
  stance: string | null;
  created_at: string | null;
  entries?: { source?: string | null; occurred_at?: string | null } | null;
}

/** Fetch one part by id — fallback when it isn't in the cached top-N parts list. */
export async function loadPart(partId: string): Promise<Part | null> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    return vaultOne(`/parts/${partId}`, 'part', rowToPart);
  }
  const { data, error } = await supabase
    .from('parts')
    .select(PART_COLUMNS)
    .eq('id', partId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return data ? rowToPart(data as PartRow) : null;
}

/** Most recent entries where a person/mention came up (reverse entry_persons lookup). */
export async function loadMentionAppearances(
  personId: string,
  limit = 100,
): Promise<{ entryId: string; context: string | null; createdAt: string | null }[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    const { items } = await vaultGet<{ items: MentionAppearanceRow[] }>(`/persons/${personId}/appearances`, {
      limit: vaultLimit(limit),
    });
    return mentionAppearancesFromRows(items);
  }
  const { data, error } = await supabase
    .from('entry_persons')
    .select('entry_id,context,created_at')
    .eq('person_id', personId)
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return mentionAppearancesFromRows(data as MentionAppearanceRow[]);
}

interface MentionAppearanceRow {
  entry_id: string | null;
  context: string | null;
  created_at: string | null;
}

function mentionAppearancesFromRows(rows: MentionAppearanceRow[]) {
  return rows
    .filter((r): r is MentionAppearanceRow & { entry_id: string } => r.entry_id != null)
    .map((r) => ({ entryId: r.entry_id, context: r.context ?? null, createdAt: r.created_at ?? null }));
}

/** Fetch one mention/person by id — fallback when it isn't in the cached top-N list. */
export async function loadMention(personId: string): Promise<Mention | null> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    return vaultOne(`/persons/${personId}`, 'person', rowToMention);
  }
  const { data, error } = await supabase
    .from('persons')
    .select(PERSON_COLUMNS)
    .eq('id', personId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return data ? rowToMention(data as PersonRow) : null;
}

/** A part that co-occurs with a person across their entries (GOO-307). */
export interface RelatedPart {
  id: string;
  name: string;
  roleCategory: string;
  color: string | null;
  coOccurrences: number;
}

/** Parts detected in the same entries a person appears in, ranked by shared-entry
 *  count (GOO-307). Owner-scoped via the RPC. Response is normalized defensively. */
export async function loadRelatedParts(personId: string, limit?: number): Promise<RelatedPart[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    const { items } = await vaultGet<{ items: unknown[] }>(`/persons/${personId}/related-parts`, {
      limit: limit != null ? vaultLimit(limit) : null,
    });
    return relatedPartsFromRows(items);
  }
  const { data, error } = await supabase.rpc('related_parts_for_mention', {
    p_person_id: personId,
    ...(limit != null ? { p_limit: limit } : {}),
  });
  if (error) throw fromPostgrestError(error);
  return relatedPartsFromRows(Array.isArray(data) ? data : []);
}

function relatedPartsFromRows(rows: unknown[]): RelatedPart[] {
  return rows
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r) => ({
      id: typeof r.part_id === 'string' ? r.part_id : '',
      name: typeof r.name === 'string' ? r.name : '',
      // Lower-cased to match the rest of the model (rowToPart / loadEntryParts).
      roleCategory: (typeof r.role_category === 'string' ? r.role_category : 'unknown').toLowerCase(),
      color: typeof r.color === 'string' ? r.color : null,
      coOccurrences: typeof r.co_occurrences === 'number' ? r.co_occurrences : 0,
    }))
    .filter((r) => r.id && r.name);
}
