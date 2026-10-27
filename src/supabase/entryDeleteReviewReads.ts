/**
 * The server reads behind the review after a single-entry delete (GOO-1041). The names, aliases and
 * whether a part has a description come from the vault's /review-facts, opened from their sealed
 * values (GOO-1034); the rest is ids, counts and flags, plain PostgREST selects under RLS. Each
 * answers for the signed-in account only, and none embeds a relation.
 *
 * Every read is pinned to the account the delete was offered to: a session that moved to another
 * account refuses before sending anything. Any failed read throws, and the caller offers no review:
 * a guess from cached rows could offer a part another entry still names.
 */
import { supabase, requireSupabaseSession } from './config';
import { fromPostgrestError } from '../utils/errors';
import { vaultGet } from '../vault/vaultClient';
import type { ReviewCandidates, ReviewFacts, ReviewPartFacts, ReviewPersonFacts } from '../services/entryDeleteReview';

type PostgrestErrorLike = { message: string; code?: string | null; details?: string | null; hint?: string | null };
type Answer = { data: unknown; error: PostgrestErrorLike | null };

/** Throws when there is no session, or it is not the account the caller acts for. */
async function requireAccount(expectedUid: string | null): Promise<void> {
  const uid = await requireSupabaseSession();
  if (expectedUid && uid !== expectedUid) throw new Error('session_mismatch');
}

/** The rows a select answered, or its error thrown. The client is untyped, so the row shape is the caller's. */
async function selectRows<T>(query: PromiseLike<Answer>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw fromPostgrestError(error);
  return (data as T[] | null) ?? [];
}

/** A candidate's link count. Every candidate was counted, so a missing one is a failed read, not zero. */
function requiredCount(counts: ReadonlyMap<string, number>, id: string): number {
  const count = counts.get(id);
  if (count === undefined) throw new Error('A link count is missing');
  return count;
}

/** How many rows of `table` still have `column` = `id`. A count PostgREST did not return is a failure. */
async function linkCount(table: 'entry_parts' | 'entry_persons', column: string, id: string): Promise<number> {
  const { count, error } = await supabase.from(table).select(column, { count: 'exact', head: true }).eq(column, id);
  if (error) throw fromPostgrestError(error);
  if (typeof count !== 'number') throw new Error(`${table} returned no count`);
  return count;
}

async function countsById(table: 'entry_parts' | 'entry_persons', column: string, ids: readonly string[]) {
  const counts = await Promise.all(ids.map((id) => linkCount(table, column, id)));
  return new Map(ids.map((id, i) => [id, counts[i]]));
}

type PartRow = {
  id: string;
  name: string;
  has_description: boolean;
  description_set_by: string | null;
  description_model_written_at: string | null;
};
type PersonRow = {
  id: string;
  name: string;
  kind: string | null;
  relationship_set_by: string | null;
  name_aliases: string[] | null;
};
type VaultReviewFacts = { parts: PartRow[]; persons: PersonRow[] };

/** The content facts of the candidates, in one vault read (at most 100 ids a list; one entry's links). */
function readVaultFacts(candidates: ReviewCandidates): Promise<VaultReviewFacts> {
  return vaultGet<VaultReviewFacts>('/review-facts', {
    part_ids: candidates.partIds.join(','),
    person_ids: candidates.personIds.join(','),
  });
}
type RelationshipRow = { source_part_id: string; target_part_id: string };
type SuggestionRow = { resolved_part_id: string | null };

async function readPartFacts(parts: readonly PartRow[], ids: readonly string[]): Promise<ReviewPartFacts[]> {
  if (ids.length === 0) return [];
  const [asSource, asTarget, suggestions, counts] = await Promise.all([
    // Two selects rather than one `.or()`, so no filter string is built from ids.
    selectRows<RelationshipRow>(
      supabase
        .from('part_relationships')
        .select('source_part_id,target_part_id')
        .in('source_part_id', ids)
        .not('user_verdict', 'is', null),
    ),
    selectRows<RelationshipRow>(
      supabase
        .from('part_relationships')
        .select('source_part_id,target_part_id')
        .in('target_part_id', ids)
        .not('user_verdict', 'is', null),
    ),
    selectRows<SuggestionRow>(supabase.from('part_suggestions').select('resolved_part_id').in('resolved_part_id', ids)),
    countsById('entry_parts', 'part_id', ids),
  ]);
  const verdicts = new Set([...asSource, ...asTarget].flatMap((r) => [r.source_part_id, r.target_part_id]));
  const confirmed = new Set(suggestions.map((r) => r.resolved_part_id));
  return parts.map((p) => ({
    id: p.id,
    name: p.name,
    descriptionSetBy: p.description_set_by ?? null,
    // Only whether there is one: the vault never sends the text.
    hasDescription: p.has_description === true,
    descriptionModelWritten: !!p.description_model_written_at,
    linkCount: requiredCount(counts, p.id),
    hasUserVerdict: verdicts.has(p.id),
    confirmedFromSuggestion: confirmed.has(p.id),
  }));
}

async function readPersonFacts(persons: readonly PersonRow[], ids: readonly string[]): Promise<ReviewPersonFacts[]> {
  if (ids.length === 0) return [];
  const counts = await countsById('entry_persons', 'person_id', ids);
  return persons.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind ?? null,
    relationshipSetBy: p.relationship_set_by ?? null,
    nameAliases: p.name_aliases ?? [],
    linkCount: requiredCount(counts, p.id),
  }));
}

/** The facts the review is decided from, read fresh for the candidates the delete confirm captured. */
export async function readEntryDeleteReviewFacts(
  candidates: ReviewCandidates,
  expectedUid: string | null,
): Promise<ReviewFacts> {
  await requireAccount(expectedUid);
  if (candidates.partIds.length === 0 && candidates.personIds.length === 0) return { parts: [], persons: [] };
  const vault = await readVaultFacts(candidates);
  const [parts, persons] = await Promise.all([
    readPartFacts(vault.parts, candidates.partIds),
    readPersonFacts(vault.persons, candidates.personIds),
  ]);
  return { parts, persons };
}

async function existingIds(table: 'parts' | 'persons', ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await selectRows<{ id: string }>(supabase.from(table).select('id').in('id', ids));
  return rows.map((r) => r.id);
}

/** Which of these parts and people still exist: the check after a delete that each one went. */
export async function readRemainingLibraryRows(
  candidates: ReviewCandidates,
  expectedUid: string | null,
): Promise<ReviewCandidates> {
  await requireAccount(expectedUid);
  const [partIds, personIds] = await Promise.all([
    existingIds('parts', candidates.partIds),
    existingIds('persons', candidates.personIds),
  ]);
  return { partIds, personIds };
}
