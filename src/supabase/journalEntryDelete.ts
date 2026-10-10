/**
 * Single-entry delete (GOO-1040). Import from './journal'.
 *
 * Each RPC requires the GoodParts app, refuses a connector token, asserts the expected caller and
 * takes the account lock, so every call names the account it was started for. The answers are read
 * by services/entryDeleteAnswer.ts, which throws on a shape this build cannot read.
 *
 * A missing function (PGRST202 / 42883) throws EntryDeleteUnavailableError instead of a plain
 * error, so the flow can hide the action on a database that predates the migration. So does
 * begin_entry_delete refused for want of a grant: PR 1 ships it with no client grant, and its
 * `authenticated` grant lands in its own migration once the PR 2 worker is verified (backend
 * decision 032, rollout). Postgres refuses that call before the body runs, so nothing committed and
 * there is no stamp to clear. Only begin, and only that message: any other 42501 (app_not_allowed,
 * oauth_client_refused) still surfaces.
 *
 * Begin and cancel carry the attempt's stamp token when it has one (GOO-1050): the begin records it
 * as the stamp's owner, and cancel then acts only while it still is. delete_entry takes no token: a
 * phone that already removed the recording always finishes its delete. A database without the
 * token forms (the migration and the OTA ship apart) answers PGRST202, which nothing committed, so
 * the call is sent again without the token, as builds before GOO-1050 did.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { isMissingDeleteStampColumnError, isMissingRpcError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import { timestampMs } from './entryFindingsMapper';
import {
  isOwnAudioKey,
  parseBeginEntryDeleteAnswer,
  parseCancelEntryDeleteAnswer,
  parseEntryDeleteAnswer,
  type BeginEntryDeleteAnswer,
  type CancelEntryDeleteAnswer,
  type EntryDeleteAnswer,
} from '../services/entryDeleteAnswer';
import { EntryDeleteUnavailableError } from '../services/entryDeleteFlow';
import type { StampedEntry } from '../services/entryDeleteSweep';

type EntryDeleteRpc = 'begin_entry_delete' | 'cancel_entry_delete' | 'delete_entry' | 'verify_entry_deleted';

const BEGIN_NOT_GRANTED = 'permission denied for function begin_entry_delete';
const NO_SUCH_SIGNATURE = 'PGRST202';

function isBeginNotGranted(rpc: EntryDeleteRpc, error: { code?: string; message?: string }): boolean {
  return rpc === 'begin_entry_delete' && error.code === '42501' && error.message === BEGIN_NOT_GRANTED;
}

async function callEntryDeleteRpc(
  rpc: EntryDeleteRpc,
  entryId: string,
  expectedUid: string,
  stamp: string | null = null,
): Promise<unknown> {
  await requireSupabaseSession();
  const args = stamp === null ? { p_entry_id: entryId } : { p_entry_id: entryId, p_stamp: stamp };
  const { data, error } = await withExpectedCaller(supabase.rpc(rpc, args), expectedUid);
  if (error) {
    // PGRST202 only: PostgREST found no such signature. A 42883 comes from inside a body that ran,
    // and retrying the one-argument form would silently drop the ownership check.
    if (stamp !== null && error.code === NO_SUCH_SIGNATURE) return callEntryDeleteRpc(rpc, entryId, expectedUid);
    if (isMissingRpcError(error) || isBeginNotGranted(rpc, error)) throw new EntryDeleteUnavailableError(rpc);
    throw fromPostgrestError(error);
  }
  return data;
}

// The stamp token is required (null for none), never defaulted: a caller that drops it would send
// the legacy form and bypass stamp ownership (GOO-1050), and tsc now refuses that call.
export async function beginEntryDelete(
  entryId: string,
  expectedUid: string,
  stamp: string | null,
): Promise<BeginEntryDeleteAnswer> {
  return parseBeginEntryDeleteAnswer(await callEntryDeleteRpc('begin_entry_delete', entryId, expectedUid, stamp));
}

export async function cancelEntryDelete(
  entryId: string,
  expectedUid: string,
  stamp: string | null,
): Promise<CancelEntryDeleteAnswer> {
  return parseCancelEntryDeleteAnswer(await callEntryDeleteRpc('cancel_entry_delete', entryId, expectedUid, stamp));
}

export async function deleteEntry(entryId: string, expectedUid: string): Promise<EntryDeleteAnswer> {
  return parseEntryDeleteAnswer('delete_entry', await callEntryDeleteRpc('delete_entry', entryId, expectedUid));
}

export async function verifyEntryDeleted(entryId: string, expectedUid: string): Promise<EntryDeleteAnswer> {
  return parseEntryDeleteAnswer(
    'verify_entry_deleted',
    await callEntryDeleteRpc('verify_entry_deleted', entryId, expectedUid),
  );
}

/**
 * Removes an entry's recording under the owner's session. Refuses a key outside this account's
 * prefix rather than sending it: Storage would refuse it anyway, and the server registers such a
 * recording for the drain instead.
 *
 * Resolves true only when Storage lists the object among those it removed. No error is not proof:
 * Storage answers an empty list for an object that is absent or that its policy filtered out (a
 * request sent under another account's session), and the copy must never call that removed.
 */
export async function removeOwnEntryAudio(key: string, uid: string): Promise<boolean> {
  const objectKey = key.trim();
  if (!isOwnAudioKey(objectKey, uid)) throw new Error('Refusing to remove a recording outside this account');
  await requireSupabaseSession();
  const { data, error } = await supabase.storage.from('entry-audio').remove([objectKey]);
  if (error) throw fromPostgrestError(error);
  return (data ?? []).some((object) => object.name === objectKey);
}

interface StampedEntryRow {
  id: string;
  status: string;
  deleting_at: string;
  client_submit_key?: string | null;
  audio_object_key?: string | null;
}

function toStampedEntry(row: StampedEntryRow): StampedEntry | null {
  // Postgres sends microseconds, which Hermes' Date refuses; timestampMs cuts them to ms.
  const ms = timestampMs(row.deleting_at);
  if (ms === null) return null;
  const deletingAt = new Date(ms);
  const keyed = row.client_submit_key || row.audio_object_key;
  return {
    id: row.id,
    status: row.status,
    deletingAt,
    ...(keyed
      ? { entryKeys: { clientSubmitKey: row.client_submit_key ?? null, audioObjectKey: row.audio_object_key ?? null } }
      : {}),
  };
}

/**
 * Every stamped entry of the account (GOO-1040 launch sweep, entryDeleteSweep), not only the feed's
 * loaded pages. RLS scopes the rows to the session's account, so it reads nothing unless that is
 * `expectedUid`. A database without the column has no stamps. The submit keys travel along, so a
 * re-run delete can settle the entry's held takes (entryDeleteTakeLink).
 */
export async function loadStampedEntries(expectedUid: string): Promise<StampedEntry[]> {
  if ((await requireSupabaseSession()) !== expectedUid) return [];
  const { data, error } = await supabase
    .from('entries')
    .select('id,status,deleting_at,client_submit_key,audio_object_key')
    .not('deleting_at', 'is', null);
  if (error) {
    if (isMissingDeleteStampColumnError(error)) return [];
    throw fromPostgrestError(error);
  }
  return ((data ?? []) as StampedEntryRow[]).map(toStampedEntry).filter((e): e is StampedEntry => e !== null);
}
