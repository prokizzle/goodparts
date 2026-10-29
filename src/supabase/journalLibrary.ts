/**
 * Reading parts, people, and where each appeared, through the vault, which opens their sealed
 * values (GOO-1034). Import from './journal'.
 */
import { requireSupabaseSession } from './config';
import {
  rowToPart,
  rowToMention,
  type PartRow,
  type PersonRow,
} from './mappers';
import type { Part, Mention } from '../data/model';
import { appearancesByWhenWritten } from '../data/entryProvenance';
import { rowToEntryFindings, type EntryFindings, type EntryFindingsRow } from './entryFindingsMapper';
import { isVaultNotFound, vaultGet, vaultLimit, vaultList } from '../vault/vaultClient';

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

/** The vault's one row by id, mapped, or null for a 404. */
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

export async function loadParts(limit = 200): Promise<Part[]> {
  await requireSupabaseSession();
  // Every page up to the limit (vaultList): the merge picker asks for 500, five of the vault's pages.
  return (await vaultList<PartRow>('/parts', limit)).map(rowToPart);
}

export async function loadMentions(limit = 200): Promise<Mention[]> {
  await requireSupabaseSession();
  return (await vaultList<PersonRow>('/persons', limit)).map(rowToMention);
}

/** The per-entry parts (entry_parts join rows) for a single entry. */
export async function loadEntryParts(
  entryId: string,
): Promise<
  { partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }[]
> {
  await requireSupabaseSession();
  return entryPartsFromRows((await vaultEntryDetail(entryId))?.part_rows ?? []);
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
  return entryPersonsFromRows((await vaultEntryDetail(entryId))?.person_rows ?? []);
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
export async function loadEntryFindings(entryId: string): Promise<EntryFindings | null> {
  await requireSupabaseSession();
  return vaultOne(`/entries/${entryId}/findings`, 'entry', (row: EntryFindingsRow) => rowToEntryFindings(row));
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
 * The vault's appearance read selects `entry_parts.stance` (feeling-mindful-supabase#127,
 * present in production), so there is deliberately no retry-without-stance fallback.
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

async function readAppearances(
  partId: string,
  limit: number,
  provenance: 'lived' | 'imported',
): Promise<PartAppearanceRow[]> {
  const { items } = await vaultGet<{ items: RawAppearanceRow[] }>(`/parts/${partId}/appearances`, {
    provenance,
    limit: vaultLimit(limit),
  });
  return appearancesFromRows(items);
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
      ...(r.entries?.created_at ? { entryCreatedAt: r.entries.created_at } : {}),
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
  /**
   * `entries.created_at`: when the entry itself was written (goodparts-izw). Absent from a worker
   * that predates it; the part history then dates a take by its earliest link.
   */
  entryCreatedAt?: string;
}

interface RawAppearanceRow {
  entry_id: string | null;
  quote: string | null;
  sentiment: number | null;
  stance: string | null;
  created_at: string | null;
  entries?: { source?: string | null; occurred_at?: string | null; created_at?: string | null } | null;
}

/** Fetch one part by id — fallback when it isn't in the cached top-N parts list. */
export async function loadPart(partId: string): Promise<Part | null> {
  await requireSupabaseSession();
  return vaultOne(`/parts/${partId}`, 'part', rowToPart);
}

/** Most recent entries where a person/mention came up (reverse entry_persons lookup). */
export async function loadMentionAppearances(
  personId: string,
  limit = 100,
): Promise<{ entryId: string; context: string | null; createdAt: string | null }[]> {
  await requireSupabaseSession();
  const { items } = await vaultGet<{ items: MentionAppearanceRow[] }>(`/persons/${personId}/appearances`, {
    limit: vaultLimit(limit),
  });
  return mentionAppearancesFromRows(items);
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
  return vaultOne(`/persons/${personId}`, 'person', rowToMention);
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
 *  count (GOO-307). Owner-scoped by the vault. Response is normalized defensively. */
export async function loadRelatedParts(personId: string, limit?: number): Promise<RelatedPart[]> {
  await requireSupabaseSession();
  const { items } = await vaultGet<{ items: unknown[] }>(`/persons/${personId}/related-parts`, {
    limit: limit != null ? vaultLimit(limit) : null,
  });
  return relatedPartsFromRows(items);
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
