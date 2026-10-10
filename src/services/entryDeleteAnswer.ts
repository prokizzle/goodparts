/**
 * The answers of the four single-entry delete RPCs (GOO-1040), read defensively.
 *
 * The server contract is backend/supabase/migrations/*_entry_delete_rpcs.sql and decision 032:
 *   begin_entry_delete   {entry_id, outcome: 'begun', audio_object_key} or a refusal
 *   cancel_entry_delete  {entry_id, outcome: 'cancelled'} or a refusal
 *   delete_entry and verify_entry_deleted
 *                        {entry_id, outcome: deleted | kept | refused | deleted_with_residue,
 *                         refusal?, artifacts: [{artifact, status, count}]}
 *
 * Pure, so the wrapper in supabase/journalEntryDelete.ts stays a thin transport. An answer this
 * build cannot read throws: a delete is the one flow where guessing would be worst. A status this
 * build does not know is read as 'unknown', which the copy treats as not confirmed, never as gone.
 */

export const ENTRY_DELETE_OUTCOMES = ['deleted', 'kept', 'refused', 'deleted_with_residue'] as const;
export type EntryDeleteOutcome = (typeof ENTRY_DELETE_OUTCOMES)[number];

export const ENTRY_DELETE_STATUSES = [
  'removed',
  'not_removed',
  'none',
  'queued',
  'unknown',
  'requested_unconfirmed',
  'erased_at_processing',
] as const;
export type EntryDeleteStatus = (typeof ENTRY_DELETE_STATUSES)[number];

export interface EntryDeleteArtifact {
  artifact: string;
  status: EntryDeleteStatus;
  count: number;
}

export interface EntryDeleteAnswer {
  entryId: string;
  outcome: EntryDeleteOutcome;
  /** The server's refusal code when outcome is 'refused'; null otherwise. */
  refusal: string | null;
  artifacts: EntryDeleteArtifact[];
}

export type BeginEntryDeleteAnswer =
  | { outcome: 'begun'; audioObjectKey: string | null }
  | { outcome: 'refused'; refusal: string };

export type CancelEntryDeleteAnswer = { outcome: 'cancelled' } | { outcome: 'refused'; refusal: string };

type Row = Record<string, unknown>;

function asRow(rpc: string, data: unknown): Row {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`${rpc} returned an unexpected response`);
  }
  return data as Row;
}

/** A refusal with no readable code is still a refusal: it falls to the generic retry copy. */
function refusalCode(row: Row): string {
  return typeof row.refusal === 'string' && row.refusal.length > 0 ? row.refusal : 'unknown_refusal';
}

function readStatus(value: unknown): EntryDeleteStatus {
  return (ENTRY_DELETE_STATUSES as readonly unknown[]).includes(value) ? (value as EntryDeleteStatus) : 'unknown';
}

function readArtifact(rpc: string, value: unknown): EntryDeleteArtifact {
  const row = asRow(rpc, value);
  if (typeof row.artifact !== 'string') throw new Error(`${rpc} returned an unexpected response`);
  const count = typeof row.count === 'number' && Number.isFinite(row.count) ? row.count : 0;
  return { artifact: row.artifact, status: readStatus(row.status), count };
}

/** delete_entry and verify_entry_deleted. */
export function parseEntryDeleteAnswer(rpc: string, data: unknown): EntryDeleteAnswer {
  const row = asRow(rpc, data);
  const outcome = row.outcome;
  if (!(ENTRY_DELETE_OUTCOMES as readonly unknown[]).includes(outcome)) {
    throw new Error(`${rpc} returned an unexpected response`);
  }
  if (!Array.isArray(row.artifacts)) throw new Error(`${rpc} returned an unexpected response`);
  return {
    entryId: typeof row.entry_id === 'string' ? row.entry_id : '',
    outcome: outcome as EntryDeleteOutcome,
    refusal: outcome === 'refused' ? refusalCode(row) : null,
    artifacts: row.artifacts.map((a) => readArtifact(rpc, a)),
  };
}

export function parseBeginEntryDeleteAnswer(data: unknown): BeginEntryDeleteAnswer {
  const row = asRow('begin_entry_delete', data);
  if (row.outcome === 'refused') return { outcome: 'refused', refusal: refusalCode(row) };
  if (row.outcome !== 'begun') throw new Error('begin_entry_delete returned an unexpected response');
  const key = row.audio_object_key;
  return { outcome: 'begun', audioObjectKey: typeof key === 'string' && key.trim().length > 0 ? key.trim() : null };
}

export function parseCancelEntryDeleteAnswer(data: unknown): CancelEntryDeleteAnswer {
  const row = asRow('cancel_entry_delete', data);
  if (row.outcome === 'refused') return { outcome: 'refused', refusal: refusalCode(row) };
  if (row.outcome !== 'cancelled') throw new Error('cancel_entry_delete returned an unexpected response');
  return { outcome: 'cancelled' };
}

/** Whether a storage key lies under this account's own prefix, which only the owner may delete. */
export function isOwnAudioKey(key: string, uid: string): boolean {
  return uid.length > 0 && key.split('/')[0] === uid;
}
