/** Editing the library: renaming, deleting and merging parts and people, and undoing a merge. Split out of journal.ts (GOO-743); import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { isMissingRpcError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import { PersonDeleteUnavailableError } from '../services/personDeleteAvailability';
import { parseDepthConsentStatus, type DepthConsentStatus } from '../data/depthConsent';
import { notifyDepthConsentChanged } from '../data/depthConsentChanged';
import { vaultGet, vaultPost, vaultReadsOn, vaultWritesOn } from '../vault/vaultClient';

/** The id a vault edit answers with, in the RPC's own error wording when it is not one. */
async function vaultEditId(path: string, body: Record<string, unknown>, rpc: string, expectedUid?: string | null): Promise<string> {
  const { id } = await vaultPost<{ id: unknown }>(path, body, expectedUid);
  return requireRpcId(id, rpc);
}

function requireRpcId(data: unknown, rpc: string): string {
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error(`${rpc} returned an unexpected response`);
  }
  return data;
}

/** Result of rename_part. `collision` = the new name maps to a DIFFERENT existing
 *  part; the client should offer to merge into `collisionPartId` instead of a
 *  failed rename. When false, the rename applied. */
export interface RenamePartResult {
  id: string;
  canonicalName: string;
  collision: boolean;
  collisionPartId: string | null;
}

/** One AI-suggested name for a part (GOO-315). */
export interface PartNameSuggestion {
  name: string;
  confidence?: number;
  reason?: string;
}

/** Response of the suggest-part-names edge function. `source: 'insufficient'`
 *  means the part has nothing to ground a name in yet (no quotes/description) —
 *  the UI shows a "journal more entries" state rather than empty suggestions. */
export interface PartNameSuggestions {
  suggestions: PartNameSuggestion[];
  source: 'ai' | 'insufficient';
}

/** Ask the backend for on-demand name ideas for a part (GOO-315). Unlike the other
 *  part mutations this calls a Supabase edge function (the LLM work runs there).
 *  The response is untrusted, so normalize every field defensively. */
export async function suggestPartNames(
  partId: string,
  limit?: number,
): Promise<PartNameSuggestions> {
  await requireSupabaseSession();
  const { data, error } = await supabase.functions.invoke('suggest-part-names', {
    body: { partId, ...(limit != null ? { limit } : {}) },
  });
  if (error) throw fromPostgrestError(error);
  // A malformed payload (not an object, or missing the suggestions array when the
  // source isn't the deliberate "insufficient" signal) is a real failure — throw so
  // the caller shows an error/retry, not a misleading empty state.
  if (typeof data !== 'object' || data === null) {
    throw new Error('suggest-part-names returned a malformed response');
  }
  const d = data as { suggestions?: unknown; source?: unknown };
  const source = d.source === 'insufficient' ? 'insufficient' : 'ai';
  if (source !== 'insufficient' && !Array.isArray(d.suggestions)) {
    throw new Error('suggest-part-names returned no suggestions array');
  }
  const suggestions = Array.isArray(d.suggestions)
    ? d.suggestions
        .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
        .map((s) => ({
          name: typeof s.name === 'string' ? s.name.trim() : '',
          // Reject NaN/Infinity (both typeof 'number') and clamp into [0, 1].
          confidence:
            typeof s.confidence === 'number' && Number.isFinite(s.confidence)
              ? Math.max(0, Math.min(1, s.confidence))
              : undefined,
          reason: typeof s.reason === 'string' ? s.reason : undefined,
        }))
        .filter((s) => s.name.length > 0)
    : [];
  return { suggestions, source };
}

/** Rename a part (server recomputes canonical_name). On a canonical collision the
 *  RPC does NOT mutate and returns collision info so the UI can offer a merge. */
export async function renamePart(partId: string, name: string): Promise<RenamePartResult> {
  await requireSupabaseSession();
  const data = vaultWritesOn()
    ? await vaultPost<unknown>(`/parts/${partId}/rename`, { name })
    : await renameThroughRpc('rename_part', { p_part_id: partId, p_name: name });
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id: string; canonical_name: string; collision: boolean; collision_part_id: string | null }
    | undefined;
  if (!row || typeof row.id !== 'string') {
    throw new Error('rename_part returned an unexpected response');
  }
  return {
    id: row.id,
    canonicalName: row.canonical_name,
    collision: row.collision,
    collisionPartId: row.collision_part_id,
  };
}

async function renameThroughRpc(rpc: 'rename_part' | 'rename_person', args: Record<string, string>): Promise<unknown> {
  const { data, error } = await supabase.rpc(rpc, args);
  if (error) throw fromPostgrestError(error);
  return data;
}

/** Delete a part. entry_parts history survives (FK SET NULL); relationships cascade. */
export async function deletePart(partId: string): Promise<void> {
  await requireSupabaseSession();
  if (vaultWritesOn()) {
    await vaultPost(`/parts/${partId}/delete`);
    return;
  }
  const { error } = await supabase.rpc('delete_part', { p_part_id: partId });
  if (error) throw fromPostgrestError(error);
}

/** Delete a person (GOO-1041): the row and its links to entries; what was written stays. Pinned to
 *  `expectedUid` like the other destructive library RPCs. A missing or another account's person
 *  raises `person_not_found` (P0002). A database without the function throws
 *  PersonDeleteUnavailableError, so the caller can hide the action instead of showing an error. */
export async function deletePerson(personId: string, expectedUid?: string | null): Promise<void> {
  await requireSupabaseSession();
  if (vaultWritesOn()) {
    // A vault that answers has the function: the unavailable case belongs to the direct path.
    await vaultPost(`/persons/${personId}/delete`, {}, expectedUid);
    return;
  }
  const { error } = await withExpectedCaller(
    supabase.rpc('delete_person', { p_person_id: personId }),
    expectedUid,
  );
  if (!error) return;
  if (isMissingRpcError(error)) throw new PersonDeleteUnavailableError();
  throw fromPostgrestError(error);
}

/** Fold `secondaryId` into `primaryId` (the survivor). Optional merged name/desc.
 *  Returns the surviving primary id. */
export async function mergeParts(
  primaryId: string,
  secondaryId: string,
  name?: string | null,
  description?: string | null,
  expectedUid?: string | null,
): Promise<string> {
  await requireSupabaseSession();
  if (vaultWritesOn()) {
    return vaultEditId(
      `/parts/${primaryId}/merge`,
      { secondary_id: secondaryId, name: name ?? null, description: description ?? null },
      'merge_parts',
      expectedUid,
    );
  }
  const { data, error } = await withExpectedCaller(supabase.rpc('merge_parts', {
    p_primary_part_id: primaryId,
    p_secondary_part_id: secondaryId,
    p_name: name ?? null,
    p_description: description ?? null,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
  return requireRpcId(data, 'merge_parts');
}

/** Result of rename_person. `collision` = the new name maps to a DIFFERENT existing
 *  mention; the client should offer to merge into `collisionPersonId` instead of a
 *  failed rename. When false, the rename applied. Mirrors RenamePartResult — the two
 *  RPCs share a shape deliberately, so the screens can share a flow. */
export interface RenamePersonResult {
  id: string;
  canonicalName: string;
  collision: boolean;
  collisionPersonId: string | null;
}

/** Rename a mention (server recomputes canonical_name). On a canonical collision the
 *  RPC does NOT mutate and returns collision info so the UI can offer a merge.
 *
 *  The rename also records the previous spelling in `name_aliases`, which is what makes
 *  it survive re-detection: a later entry still using the old name resolves back to this
 *  row instead of minting a duplicate (GOO-346). */
export async function renamePerson(personId: string, name: string): Promise<RenamePersonResult> {
  await requireSupabaseSession();
  const data = vaultWritesOn()
    ? await vaultPost<unknown>(`/persons/${personId}/rename`, { name })
    : await renameThroughRpc('rename_person', { p_person_id: personId, p_name: name });
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id: string; canonical_name: string; collision: boolean; collision_person_id: string | null }
    | undefined;
  if (!row || typeof row.id !== 'string') {
    throw new Error('rename_person returned an unexpected response');
  }
  return {
    id: row.id,
    canonicalName: row.canonical_name,
    collision: row.collision,
    collisionPersonId: row.collision_person_id ?? null,
  };
}

/** Fold `secondaryId` person into `primaryId` (the survivor keeps its name). Used to
 *  resolve a person disambiguation prompt (GOO-330). Returns the surviving id. */

/** GOO-457: set or clear a person's relationship. Setting hands the field to
 *  the user (detection can no longer overwrite it); clearing returns it to
 *  model control. No collision branch — relationship is not an identity key. */
export async function updatePersonRelationship(
  personId: string,
  relationship: string | null,
): Promise<{ id: string; relationship: string | null; setBy: string }> {
  await requireSupabaseSession();
  let data: unknown;
  if (vaultWritesOn()) {
    // The vault answers with the row opened (`person`), the relationship sealed or not.
    data = (await vaultPost<{ person: unknown }>(`/persons/${personId}/relationship`, { relationship })).person;
  } else {
    const answer = await supabase.rpc('update_person_relationship', {
      p_person_id: personId,
      p_relationship: relationship,
    });
    if (answer.error) throw fromPostgrestError(answer.error);
    data = answer.data;
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id?: unknown; relationship?: unknown; relationship_set_by?: unknown }
    | undefined;
  if (!row || typeof row.id !== 'string') {
    throw new Error('update_person_relationship returned an unexpected response');
  }
  return {
    id: row.id,
    relationship: typeof row.relationship === 'string' ? row.relationship : null,
    setBy: typeof row.relationship_set_by === 'string' ? row.relationship_set_by : 'model',
  };
}
export async function mergePersons(primaryId: string, secondaryId: string, expectedUid?: string | null): Promise<string> {
  await requireSupabaseSession();
  if (vaultWritesOn()) return vaultEditId(`/persons/${primaryId}/merge`, { secondary_id: secondaryId }, 'merge_persons', expectedUid);
  const { data, error } = await withExpectedCaller(supabase.rpc('merge_persons', {
    p_primary_person_id: primaryId,
    p_secondary_person_id: secondaryId,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
  return requireRpcId(data, 'merge_persons');
}

/** The most recent still-undoable merge whose survivor is `primaryId`, or null.
 *  Lets the UI offer an Undo affordance right after a merge (GOO-312). */
export interface UndoableMerge {
  mergeId: string;
  secondaryName: string;
}

export async function getUndoableMerge(primaryId: string): Promise<UndoableMerge | null> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    const { merge } = await vaultGet<{ merge: { merge_id?: unknown; secondary_name?: unknown } | null }>(
      `/parts/${primaryId}/undoable-merge`,
    );
    if (!merge || typeof merge.merge_id !== 'string') return null;
    return { mergeId: merge.merge_id, secondaryName: typeof merge.secondary_name === 'string' ? merge.secondary_name : '' };
  }
  const { data, error } = await supabase.rpc('get_undoable_merge', { p_primary_part_id: primaryId });
  if (error) throw fromPostgrestError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { merge_id?: unknown; secondary_name?: unknown }
    | undefined;
  if (!row || typeof row.merge_id !== 'string') return null;
  return {
    mergeId: row.merge_id,
    secondaryName: typeof row.secondary_name === 'string' ? row.secondary_name : '',
  };
}

/** Reverse a merge (GOO-312): restores both parts to their pre-merge state.
 *  Returns the restored secondary part id. Pinned to `expectedUid` like the merges: undo_merge
 *  refuses with session_mismatch when the session moved to another account (GOO-1134). */
export async function undoMerge(mergeId: string, expectedUid?: string | null): Promise<string> {
  await requireSupabaseSession();
  if (vaultWritesOn()) return vaultEditId(`/part-merges/${mergeId}/undo`, {}, 'undo_merge', expectedUid);
  const { data, error } = await withExpectedCaller(supabase.rpc('undo_merge', { p_merge_id: mergeId }), expectedUid);
  if (error) throw fromPostgrestError(error);
  return requireRpcId(data, 'undo_merge');
}

/** A part's go-deeper consent (GOO-745). 'not_yet' where nothing was ever recorded. */
export async function getPartDepthConsent(partId: string): Promise<DepthConsentStatus> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('get_part_depth_consent', { p_part_id: partId });
  if (error) throw fromPostgrestError(error);
  const status = parseDepthConsentStatus(data);
  if (!status) throw new Error('get_part_depth_consent returned an unexpected response');
  return status;
}

/** Grant or revoke go-deeper consent for one part (GOO-745). Pinned to `expectedUid`, like the other
 *  account-scoped writes: if the session moved to another account, the server refuses with
 *  session_mismatch instead of applying the tap to the account now signed in. Once the write
 *  lands, the Visit on the same screen is told (GOO-609), so a revoke hides it at once. */
export async function setPartDepthConsent(
  partId: string,
  status: DepthConsentStatus,
  expectedUid: string | null,
): Promise<void> {
  await requireSupabaseSession();
  const { error } = await withExpectedCaller(
    supabase.rpc('set_part_depth_consent', { p_part_id: partId, p_status: status }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  notifyDepthConsentChanged({ partId, status });
}
