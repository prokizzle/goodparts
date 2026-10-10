/**
 * The single-entry delete wired to the real Supabase calls, the transcription queue and Sentry
 * (GOO-1040). The order and every decision live in entryDeleteFlow.ts; this only supplies effects.
 *
 * The store loads this module lazily, when a delete is actually asked for: it pulls in the
 * recording queue, whose native modules the store has no other reason to load.
 *
 * Telemetry: flow 'entryDelete', the entry id and a reason. Never content, never an artifact key
 * (the recording's key carries the account's uid, GOO-1016), and no PostHog event: that taxonomy
 * is closed (decisions 030/034).
 */
import * as Sentry from '@sentry/react-native';
import {
  beginEntryDelete,
  cancelEntryDelete,
  deleteEntry,
  removeOwnEntryAudio,
  verifyEntryDeleted,
} from '../supabase/journal';
import { ensureTranscriptionStartup } from './recordingTranscriptionStartup';
import { discardTranscription } from './recordingQueueControls';
import { queueRuntime } from './transcriptionQueueRuntime';
import { markEntryDeleteUnavailable } from './entryDeleteAvailability';
import { runEntryDelete, type EntryDeleteResult } from './entryDeleteFlow';
import type { EntryDeleteQueueSnapshot, PendingTakeStatuses } from './entryDeletePlan';
import { forgetOwedEntryDeleteCancel, oweEntryDeleteCancel, settleEntryDeleteCancel } from './entryDeleteOwedCancels';
import { newEntryDeleteStamp } from './entryDeleteStamp';
import { joinEntryDelete } from './entryDeleteInFlight';
import { ownerAfterMerge } from './mergedTakeOwners';
import { settleTakeOfDeletedEntry } from './transcriptionDrain/entryDeletedTake';
import type { EntryTakeKeys } from './entryDeleteTakeLink';

/**
 * This phone's durable queue, read after the startup sweep: before it hydrates the job list is
 * empty, and "no takes" is exactly the answer that would let a delete through (as pendingTakeCount).
 */
export async function entryDeleteQueueSnapshot(): Promise<EntryDeleteQueueSnapshot> {
  await ensureTranscriptionStartup();
  return {
    jobs: queueRuntime.persistedJobs,
    mergedOwners: queueRuntime.mergedOwners,
    persistedJobsUnreadable: queueRuntime.persistedJobsUnreadable,
    wavListingUnreadable: queueRuntime.wavListingUnreadable,
    mergedOwnersUnreadable: queueRuntime.mergedOwnersUnreadable,
  };
}

export interface DeleteEntryEverywhereRequest {
  entryId: string;
  uid: string;
  liveStatus: string;
  /** Whether the session that asked is still current; checked before each step. */
  isCurrent: () => boolean;
  pendingStatuses?: PendingTakeStatuses;
  /** A collection withdrawal stands, so a received or transcribing take is parked (entryDeletePlan). */
  collectionWithdrawn?: boolean;
  /** The entry carries a delete stamp a kept delete left (entryDeletePlan). */
  deleteStamped?: boolean;
  /** The entry's submit keys, which link a held take to it (entryDeleteTakeLink). */
  entryKeys?: EntryTakeKeys;
}

/**
 * A second request for an entry this account is already deleting joins the running delete and gets
 * its result (entryDeleteInFlight): two flows on one stamp could each cancel it under the other.
 */
export function deleteEntryEverywhere(request: DeleteEntryEverywhereRequest): Promise<EntryDeleteResult> {
  return joinEntryDelete(request.uid, request.entryId, () => runOnce(request));
}

async function runOnce({
  entryId,
  uid,
  liveStatus,
  isCurrent,
  pendingStatuses,
  collectionWithdrawn,
  deleteStamped,
  entryKeys,
}: DeleteEntryEverywhereRequest): Promise<EntryDeleteResult> {
  // A cancel already on its way is waited out, so it cannot land after this attempt's begin. One
  // still owed stays owed until begin re-stamps the entry (takeOverCancel): a plan or begin refusal
  // sends nothing, so the earlier stamp would otherwise be left with nothing to clear it. While this
  // attempt runs, a flush skips the entry (entryDeleteInFlight).
  await settleEntryDeleteCancel(uid, entryId);
  // This attempt's stamp token (GOO-1050): begin records it, and this attempt's cancel, sent or
  // owed, acts only while it is still the latest begin's. delete_entry takes none. Made before begin, so a begin whose
  // answer is lost is still cancelled under it.
  const stamp = newEntryDeleteStamp();
  const result = await runEntryDelete(
    { entryId, uid, liveStatus, pendingStatuses, collectionWithdrawn, deleteStamped, entryKeys },
    {
      queueSnapshot: entryDeleteQueueSnapshot,
      begin: (id) => beginEntryDelete(id, uid, stamp),
      cancel: (id) => cancelEntryDelete(id, uid, stamp),
      removeOwnAudio: (key) => removeOwnEntryAudio(key, uid),
      deleteEntry: (id) => deleteEntry(id, uid),
      verify: (id) => verifyEntryDeleted(id, uid),
      discardJob: discardTranscription,
      settleHeldTake: settleTakeOfDeletedEntry,
      isCurrent,
      // Owed to the account a proven merge moved the entry into, if one did meanwhile: the source
      // account is never current again, and the claim moved the stamped entry (GOO-1040).
      oweCancel: (id) => oweEntryDeleteCancel(ownerAfterMerge(uid, queueRuntime.mergedOwners), id, stamp),
      takeOverCancel: (id) => forgetOwedEntryDeleteCancel(uid, id),
      markUnavailable: markEntryDeleteUnavailable,
      warn: (reason) => {
        Sentry.captureMessage('entryDelete', { level: 'warning', tags: { flow: 'entryDelete', reason, entryId } });
      },
      reportError: (error) => {
        Sentry.captureException(error, { tags: { flow: 'entryDelete', entryId } });
      },
    },
  );
  // A kept delete keeps its stamp; the launch sweep cancels it under this token if the re-run fails.
  return result.kind === 'kept' ? { ...result, stamp } : result;
}
