/**
 * Part Visits (GOO-609): a short written check-in with one part, stored by create_visit and read
 * back by list_visits (GOO-607, 20260925000003_part_visits.sql). Import from './journal'.
 *
 * Both kinds share the table and the RPCs. A self-finding practice (GOO-706) names no part and
 * takes no stance, because Self is not a part (decision 017); it may carry a label instead.
 */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import { isMissingRpcError } from './schemaErrors';
import { requireCollectionGrant, serverGrantRefusalOr } from '../services/collectionGrant';
import type { PartStance } from '../data/partStances';
import { vaultGet, vaultLimit, vaultPost, vaultReadsOn, vaultWritesOn } from '../vault/vaultClient';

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

/** The one successful shape create_visit returns for either kind of Visit. */
function createVisitId(data: unknown): string {
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('create_visit returned an unexpected response');
  }
  return data;
}

interface CreateVisitArgs {
  p_kind: 'part' | 'self_finding';
  p_part_id: string | null;
  p_prompt_id: string;
  p_started_at: string;
  p_completed_at: string;
  p_stance: PartStance | null;
  p_label?: string | null;
  p_note: string | null;
  p_client_key: string;
}

/**
 * The common write boundary for the two Visit kinds. Both must pin the RPC to the account that
 * began it and validate the idempotent answer before their caller can report a stored Visit.
 */
async function createVisit(args: CreateVisitArgs, expectedUid: string | null): Promise<string> {
  try {
    return await sendVisit(args, expectedUid);
  } catch (error) {
    // GOO-1020: a server collection-grant refusal reads as the client gate's `unknown`, so the
    // Visit is kept and offered again, as when the grant cannot be checked.
    throw serverGrantRefusalOr(error);
  }
}

async function sendVisit(args: CreateVisitArgs, expectedUid: string | null): Promise<string> {
  await requireSupabaseSession();
  if (vaultWritesOn()) {
    // The same fields without the RPC's p_ prefix (worker vault/writes.ts VISIT_KEYS); p_label stays
    // out of a part Visit's body, as it stays out of its RPC call.
    const body = Object.fromEntries(Object.entries(args).map(([key, value]) => [key.replace(/^p_/, ''), value]));
    const { id } = await vaultPost<{ id: unknown }>('/visits', body, expectedUid);
    return createVisitId(id);
  }
  const { data, error } = await withExpectedCaller(supabase.rpc('create_visit', args), expectedUid);
  if (error) throw fromPostgrestError(error);
  return createVisitId(data);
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
  // A Visit's note is journal text: never sent without the collection grant (GOO-918).
  await requireCollectionGrant(expectedUid);
  return createVisit({
    p_kind: 'part',
    p_part_id: input.partId,
    p_prompt_id: input.promptId,
    p_started_at: input.startedAt,
    p_completed_at: input.completedAt,
    p_stance: input.stance,
    p_note: input.note,
    p_client_key: input.clientKey,
  }, expectedUid);
}

/**
 * One part's Visits, newest first (completed_at desc, then id), at most `limit`. Always passes the
 * part id: list_visits with a null part returns every Visit, self-finding practices included.
 */
export async function listPartVisits(partId: string, limit: number): Promise<PartVisitRow[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    const { items } = await vaultGet<{ items: unknown[] }>('/visits', { part_id: partId, limit: vaultLimit(limit) });
    return items.flatMap(toPartVisitRow);
  }
  const { data, error } = await supabase.rpc('list_visits', { p_part_id: partId, p_limit: limit });
  if (error) throw fromPostgrestError(error);
  if (!Array.isArray(data)) throw new Error('list_visits returned an unexpected response');
  return data.flatMap(toPartVisitRow);
}

type VisitKind = 'part' | 'self_finding';

interface VisitRowBase {
  row: Record<string, unknown>;
  id: string;
  promptId: string;
  startedAt: string;
  completedAt: string;
}

/**
 * Reads the fields every Visit kind needs before its mapper handles kind-specific metadata.
 * A partial or cross-kind row is dropped rather than being presented as a completed practice.
 */
function visitRowBase(raw: unknown, kind: VisitKind): VisitRowBase | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as Record<string, unknown>;
  const { id, prompt_id: promptId, started_at: startedAt, completed_at: completedAt } = row;
  if (
    row.kind !== kind ||
    typeof id !== 'string' ||
    typeof promptId !== 'string' ||
    typeof startedAt !== 'string' ||
    typeof completedAt !== 'string'
  ) {
    return null;
  }
  return { row, id, promptId, startedAt, completedAt };
}

/** A list_visits row as a PartVisitRow, or nothing for a row that is not a whole part Visit. */
function toPartVisitRow(raw: unknown): PartVisitRow[] {
  const base = visitRowBase(raw, 'part');
  if (!base || typeof base.row.part_id !== 'string') return [];
  return [{
    id: base.id,
    partId: base.row.part_id,
    promptId: base.promptId,
    stance: typeof base.row.stance === 'string' ? base.row.stance : null,
    note: typeof base.row.note === 'string' ? base.row.note : null,
    startedAt: base.startedAt,
    completedAt: base.completedAt,
  }];
}

/** One stored self-finding practice. `label` is kept raw, so selfFindingLabelWord decides what shows. */
export interface SelfFindingVisitRow {
  id: string;
  promptId: string;
  label: string | null;
  note: string | null;
  startedAt: string;
  completedAt: string;
}

export interface CreateSelfFindingVisitInput {
  promptId: string;
  startedAt: string;
  completedAt: string;
  label: string | null;
  note: string | null;
  /** Makes a retry idempotent, as a part Visit's does. */
  clientKey: string;
}

/**
 * Stores a self-finding practice (GOO-706) and returns its id, pinned to `expectedUid` as
 * createPartVisit is. It names no part and sends no stance: create_visit refuses a self-finding
 * row with either (invalid_visit_shape). A retry must resend the same payload.
 */
export async function createSelfFindingVisit(
  input: CreateSelfFindingVisitInput,
  expectedUid: string | null,
): Promise<string> {
  await requireCollectionGrant(expectedUid);
  return createVisit({
    p_kind: 'self_finding',
    p_part_id: null,
    p_prompt_id: input.promptId,
    p_started_at: input.startedAt,
    p_completed_at: input.completedAt,
    p_stance: null,
    p_label: input.label,
    p_note: input.note,
    p_client_key: input.clientKey,
  }, expectedUid);
}

/**
 * The recent practices, or `unavailable` when the server's list_visits cannot filter by kind.
 * There is no lossy fallback: an unfiltered read with a null part returns every Visit, so newer
 * part Visits could crowd every practice out of any window and the list would be wrong.
 */
export type SelfFindingVisitList =
  | { status: 'listed'; rows: SelfFindingVisitRow[] }
  | { status: 'unavailable' };

/**
 * The newest self-finding practices, at most `limit`, in list_visits' order.
 *
 * Asks the server for that kind (p_kind, 20260926000011), so the limit counts practices and part
 * Visits cannot crowd them out. The migration applies on merge, before the OTA carrying this
 * bundle publishes. If it has not (it failed, or a build reaches a database without it), PostgREST
 * finds no function taking p_kind (isMissingRpcError): the list is `unavailable`, reported to
 * Sentry as a warning, and the screen hides it rather than showing a wrong one. Any other error
 * surfaces as it is.
 */
export async function listSelfFindingVisits(limit: number): Promise<SelfFindingVisitList> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    // The vault's RPC always filters by kind (GOO-1034), so there is no `unavailable` on this path.
    const { items } = await vaultGet<{ items: unknown[] }>('/visits', { kind: 'self_finding', limit: vaultLimit(limit) });
    return { status: 'listed', rows: items.flatMap(toSelfFindingVisitRow).slice(0, limit) };
  }
  const { data, error } = await supabase.rpc('list_visits', { p_part_id: null, p_limit: limit, p_kind: 'self_finding' });
  if (error) {
    if (!isMissingRpcError(error)) throw fromPostgrestError(error);
    Sentry.captureMessage('list_visits has no kind filter: recent practices hidden', {
      level: 'warning',
      tags: { flow: 'listSelfFindingVisits', reason: 'missing_rpc' },
      extra: { code: error.code },
    });
    return { status: 'unavailable' };
  }
  if (!Array.isArray(data)) throw new Error('list_visits returned an unexpected response');
  return { status: 'listed', rows: data.flatMap(toSelfFindingVisitRow).slice(0, limit) };
}

/** A list_visits row as a SelfFindingVisitRow, or nothing for a part Visit or a partial row. */
function toSelfFindingVisitRow(raw: unknown): SelfFindingVisitRow[] {
  const base = visitRowBase(raw, 'self_finding');
  if (!base) return [];
  return [{
    id: base.id,
    promptId: base.promptId,
    label: typeof base.row.label === 'string' ? base.row.label : null,
    note: typeof base.row.note === 'string' ? base.row.note : null,
    startedAt: base.startedAt,
    completedAt: base.completedAt,
  }];
}
