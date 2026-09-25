/**
 * Part Visits (GOO-609): a short written check-in with one part, stored by create_visit and read
 * back by list_visits (GOO-607, 20260925000003_part_visits.sql). Import from './journal'.
 *
 * Only the part kind is here. The self-finding kind shares the table and the RPCs but has no
 * caller in the app yet.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import type { PartStance } from '../data/partStances';

/** One stored part Visit. `stance` is kept raw, so partStanceLabel decides what is shown. */
export interface PartVisitRow {
  id: string;
  partId: string;
  promptId: string;
  stance: string | null;
  note: string | null;
  startedAt: string;
  completedAt: string;
}

export interface CreatePartVisitInput {
  partId: string;
  promptId: string;
  startedAt: string;
  completedAt: string;
  stance: PartStance | null;
  note: string | null;
  /** Makes a retry idempotent: the server answers a key it has seen with that Visit's id. */
  clientKey: string;
}

/**
 * Stores a part Visit and returns its id. Pinned to `expectedUid`, like the other account-scoped
 * writes: if the session moved to another account, the server refuses with session_mismatch.
 *
 * `p_label` is never sent. A part Visit's label is its stance, and create_visit refuses a part
 * Visit that carries a label (invalid_visit_shape); leaving the argument out takes its null
 * default. The server looks the key up before it checks anything else, so a retry must resend
 * the same payload, not an edited one.
 */
export async function createPartVisit(input: CreatePartVisitInput, expectedUid: string | null): Promise<string> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(supabase.rpc('create_visit', {
    p_kind: 'part',
    p_part_id: input.partId,
    p_prompt_id: input.promptId,
    p_started_at: input.startedAt,
    p_completed_at: input.completedAt,
    p_stance: input.stance,
    p_note: input.note,
    p_client_key: input.clientKey,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('create_visit returned an unexpected response');
  }
  return data;
}

/**
 * One part's Visits, newest first (completed_at desc, then id), at most `limit`. Always passes the
 * part id: list_visits with a null part returns every Visit, self-finding practices included.
 */
export async function listPartVisits(partId: string, limit: number): Promise<PartVisitRow[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('list_visits', { p_part_id: partId, p_limit: limit });
  if (error) throw fromPostgrestError(error);
  if (!Array.isArray(data)) throw new Error('list_visits returned an unexpected response');
  return data.flatMap(toPartVisitRow);
}

/** A list_visits row as a PartVisitRow, or nothing for a row that is not a whole part Visit. */
function toPartVisitRow(raw: unknown): PartVisitRow[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const r = raw as Record<string, unknown>;
  const { id, part_id: partId, prompt_id: promptId, started_at: startedAt, completed_at: completedAt } = r;
  if (
    r.kind !== 'part' ||
    typeof id !== 'string' ||
    typeof partId !== 'string' ||
    typeof promptId !== 'string' ||
    typeof startedAt !== 'string' ||
    typeof completedAt !== 'string'
  ) {
    return [];
  }
  return [{
    id,
    partId,
    promptId,
    stance: typeof r.stance === 'string' ? r.stance : null,
    note: typeof r.note === 'string' ? r.note : null,
    startedAt,
    completedAt,
  }];
}
