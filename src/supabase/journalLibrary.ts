/** Reading the library: parts, people, insights, and where each appeared. Split out of journal.ts (GOO-743); import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { isMissingEmbedError, isMissingInsightDetailColumnError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import {
  rowToPart,
  rowToMention,
  rowToInsight,
  isInsightActive,
  type PartRow,
  type PersonRow,
  type InsightRow,
} from './mappers';
import type { Part, Mention, Insight } from '../data/model';
import { rowToEntryFindings, type EntryFindings, type EntryFindingsRow } from './entryFindingsMapper';

export async function loadParts(limit = 200): Promise<Part[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('parts')
    .select('id,name,canonical_name,role_category,description,summary,frequency,color,first_seen,last_seen')
    .order('frequency', { ascending: false })
    // A tiebreak, so equal frequencies come back in one order every time (GOO-910).
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as PartRow[]).map(rowToPart);
}

export async function loadMentions(limit = 200): Promise<Mention[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('persons')
    .select('id,name,canonical_name,relationship,kind,valence,frequency,summary,first_mentioned,last_mentioned')
    .order('frequency', { ascending: false })
    // A tiebreak, so equal frequencies come back in one order every time (GOO-910).
    .order('id', { ascending: true })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as PersonRow[]).map(rowToMention);
}

const INSIGHT_COLUMNS =
  'id,type,title,body,detail_body,icon,accent_color,priority,is_read,created_at,expires_at';
const LEGACY_INSIGHT_COLUMNS =
  'id,type,title,body,icon,accent_color,priority,is_read,created_at,expires_at';

// insight_entries carries the evidence behind each claim. Embedded rather than
// fetched per-insight so opening the tab stays one round trip; the join is tiny
// (at most a handful of rows per insight) and RLS scopes both sides to the owner.
const INSIGHT_EVIDENCE_EMBED = 'insight_entries(entries(id,title,summary,created_at))';
const INSIGHT_PARTS_EMBED = 'insight_parts(parts(id,name,role_category))';
const INSIGHT_SELECT = `${INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED},${INSIGHT_PARTS_EMBED}`;
const LEGACY_INSIGHT_SELECT = `${LEGACY_INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED}`;

type InsightSelect<T> = (columns: string) => PromiseLike<{
  data: T;
  error: { message: string; code?: string | null; details?: string | null; hint?: string | null } | null;
}>;

/**
 * Read insights across independently deployed app and schema versions.
 *
 * PostgREST rejects the WHOLE select when it cannot resolve a column or embed, so both the
 * list and detail readers must make the same narrow fallbacks: first omit `detail_body`, then
 * omit joins. Any other error still reaches the caller rather than being mistaken for a
 * deployment-order mismatch.
 */
async function selectInsightsWithSchemaFallback<T>(select: InsightSelect<T>): Promise<T> {
  let { data, error } = await select(INSIGHT_SELECT);
  let legacyColumns = false;

  if (error && isMissingInsightDetailColumnError(error)) {
    legacyColumns = true;
    ({ data, error } = await select(LEGACY_INSIGHT_SELECT));
  }

  if (error && isMissingEmbedError(error)) {
    ({ data, error } = await select(legacyColumns ? LEGACY_INSIGHT_COLUMNS : INSIGHT_COLUMNS));
  }
  if (error) throw fromPostgrestError(error);
  return data;
}

export async function loadInsights(limit = 20): Promise<Insight[]> {
  await requireSupabaseSession();
  const nowIso = new Date().toISOString();
  const select = (columns: string) =>
    supabase
      .from('insights')
      .select(columns)
      // Filter expiry server-side so `limit` counts active rows, not expired ones.
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('created_at', { ascending: false })
      .limit(limit);

  const data = await selectInsightsWithSchemaFallback(select);
  // isInsightActive guards the edge where expiry passes between query and render.
  // `as unknown as` for the same reason as the entry loaders above: supabase-js cannot
  // type an embedded relation from a runtime select string.
  return (data as unknown as InsightRow[]).filter((r) => isInsightActive(r)).map(rowToInsight);
}

/** One insight for a detail route that was opened outside the cached top 20. */
export async function loadInsight(insightId: string): Promise<Insight | null> {
  await requireSupabaseSession();
  const select = (columns: string) =>
    supabase.from('insights').select(columns).eq('id', insightId).maybeSingle();
  const data = await selectInsightsWithSchemaFallback(select);
  if (!data) return null;
  const row = data as unknown as InsightRow;
  return isInsightActive(row) ? rowToInsight(row) : null;
}

/** Mark an insight read (RLS + column grant allow only this field). */
export async function markInsightRead(insightId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.from('insights').update({ is_read: true }).eq('id', insightId);
  if (error) throw fromPostgrestError(error);
}

/** The per-entry parts (entry_parts join rows) for a single entry. */
export async function loadEntryParts(
  entryId: string,
): Promise<
  { partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }[]
> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entry_parts')
    .select('part_id,name,role_category,quote,sentiment')
    .eq('entry_id', entryId);
  if (error) throw fromPostgrestError(error);
  return (
    data as {
      part_id: string | null;
      name: string;
      role_category: string;
      quote: string | null;
      sentiment: number | null;
    }[]
  )
    // Drop rows whose part wasn't resolved rather than fabricating an empty id.
    .filter(
      (
        r,
      ): r is {
        part_id: string;
        name: string;
        role_category: string;
        quote: string | null;
        sentiment: number | null;
      } => r.part_id != null,
    )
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
 * the "I renamed Kit to Kit and it still says Kit" report.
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
  const { data, error } = await supabase
    .from('entry_persons')
    .select('person_id,name,context,persons(name)')
    .eq('entry_id', entryId);
  if (error) throw fromPostgrestError(error);
  return (
    data as {
      person_id: string | null;
      name: string;
      context: string | null;
      // PostgREST returns an embedded to-one relation as an object, but types it as an
      // array under some generation paths; accept both rather than trusting one shape.
      persons: { name: string | null } | { name: string | null }[] | null;
    }[]
  ).map((r) => {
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
): Promise<
  { entryId: string; quote: string | null; sentiment: number | null; stance: string | null; createdAt: string | null }[]
> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entry_parts')
    .select('entry_id,quote,sentiment,stance,created_at')
    .eq('part_id', partId)
    // nullsFirst:false — Postgres puts NULLs first on DESC by default.
    .order('created_at', { ascending: false, nullsFirst: false })
    // Bound the result — a frequent part could otherwise pull thousands of rows
    // into a non-virtualized ScrollView.
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (
    data as {
      entry_id: string | null;
      quote: string | null;
      sentiment: number | null;
      stance: string | null;
      created_at: string | null;
    }[]
  )
    .filter(
      (
        r,
      ): r is {
        entry_id: string;
        quote: string | null;
        sentiment: number | null;
        stance: string | null;
        created_at: string | null;
      } => r.entry_id != null,
    )
    .map((r) => ({
      entryId: r.entry_id,
      quote: r.quote ?? null,
      sentiment: typeof r.sentiment === 'number' ? r.sentiment : null,
      // Raw, uncoerced: `partStanceLabel` is the one place an unrecognised value
      // is dropped, so there is one rule and no chance of two disagreeing.
      stance: typeof r.stance === 'string' ? r.stance : null,
      createdAt: r.created_at ?? null,
    }));
}

/** Fetch one part by id — fallback when it isn't in the cached top-N parts list. */
export async function loadPart(partId: string): Promise<Part | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('parts')
    .select('id,name,canonical_name,role_category,description,summary,frequency,color,first_seen,last_seen')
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
  const { data, error } = await supabase
    .from('entry_persons')
    .select('entry_id,context,created_at')
    .eq('person_id', personId)
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as { entry_id: string | null; context: string | null; created_at: string | null }[])
    .filter((r): r is { entry_id: string; context: string | null; created_at: string | null } => r.entry_id != null)
    .map((r) => ({ entryId: r.entry_id, context: r.context ?? null, createdAt: r.created_at ?? null }));
}

/** Fetch one mention/person by id — fallback when it isn't in the cached top-N list. */
export async function loadMention(personId: string): Promise<Mention | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('persons')
    .select('id,name,canonical_name,relationship,kind,valence,frequency,summary,first_mentioned,last_mentioned')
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
  const { data, error } = await supabase.rpc('related_parts_for_mention', {
    p_person_id: personId,
    ...(limit != null ? { p_limit: limit } : {}),
  });
  if (error) throw fromPostgrestError(error);
  return (Array.isArray(data) ? data : [])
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
