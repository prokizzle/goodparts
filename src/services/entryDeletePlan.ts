/**
 * Whether this device may start deleting an entry, decided before anything reaches the server
 * (GOO-1040, design §1 and §5).
 *
 * The server refuses an entry that is still in flight. What it cannot see is this phone's durable
 * transcription queue: a take recorded here that has not been submitted yet has no entry row, so
 * nothing on the server knows it is still owed. Deleting while one is owed could leave a recording
 * that later lands as a new entry, or a stamped take whose cleanup the delete never ran. So the
 * plan refuses, with a reason the copy turns into the action that clears it:
 *
 *   entry_running      the entry is still being processed; wait for it to finish. A take parked by
 *                      a collection withdrawal is not (decision 032 step 1): its status reads as
 *                      running, but nothing runs it while the withdrawal stands, so the plan lets
 *                      begin decide, which refuses one that is really running as entry_in_flight.
 *                      Nor is an entry carrying a delete stamp once no withdrawal stands: a delete
 *                      answered 'kept' left it, its status is frozen, and this is the retry.
 *   queue_unreadable   the queue, its WAV listing or the merged-owner list could not be read, so
 *                      "nothing owed" cannot be proven. Read as unknown, the same way the sign-in
 *                      guard reads it (resolvedPendingTakeCount).
 *   queue_owes_*       a take this account owns (merged owners and ownerless takes included, as
 *                      pendingTakeCountForOwner counts them) has not been submitted yet. What clears
 *                      it depends on the take's card (pendingStatuses), so each state has its code:
 *                        queue_owes_action   failed or stranded: retry or discard it;
 *                        queue_owes_consent  waiting for the collection choice: choose or discard;
 *                        queue_owes_submit   transcribing, offline, or no card yet: wait for it to
 *                                            finish saving (reconnecting if offline).
 *                      The one the user has to act on leads, as leadPendingTake ranks them.
 *                      A take whose entry was deleted (card 'entry_deleted') owes nothing: the
 *                      server refuses it every time, so it can never land as an entry, and its card
 *                      offers Discard alone. Nor does one refused because its entry is being deleted
 *                      (card 'entry_deleting'): its entry already exists, so it cannot land as a new
 *                      one, and counting it would refuse the very delete that clears the stamp.
 *
 * Otherwise it proceeds and names the stamped takes for this entry, the local recordings the
 * delete removes once the server confirms the entry is gone. It also names this account's takes
 * held as 'entry_deleting' with no entry stamped on them. With the entry's submit keys
 * (`entryKeys`), the server's own equality says which are this entry's (entryDeleteTakeLink):
 * those are `entryHeldJobIds`, settled as Retry would settle them once the delete is confirmed,
 * and the rest belong to other entries and are left out. Without the keys the refusal does not
 * say which entry refused a held take, so each may be this entry's own: `heldJobIds`, never
 * discarded (one may belong to another stamped entry), and counted as kept on this phone rather
 * than reported gone.
 */
import { isRunningStatus } from '../data/pipelineUtils';
import { ownerAfterMerge, type MergedTakeOwner } from './mergedTakeOwners';
import { hasTakeOwner } from './transcriptionQueueOwnership';
import { isAlreadySubmitted, type TranscriptionJob } from './transcriptionQueue';
import type { PendingTranscription } from '../store/pendingTranscriptions';
import { entryDeletedTakePurge } from '../components/journal/deleteEntryCopy';
import { isEntryDeletingCard } from './entryDeletingRefusal';
import { deletableWhileRunning } from './entryDeleteParked';
import { isTakeOfEntry, type EntryTakeKeys } from './entryDeleteTakeLink';

const PLAN_REFUSAL_CODES = [
  'entry_running',
  'queue_unreadable',
  'queue_owes_submit',
  'queue_owes_action',
  'queue_owes_consent',
] as const;

export type EntryDeletePlanRefusal = (typeof PLAN_REFUSAL_CODES)[number];

/** Whether a refusal came from this phone's plan, before anything reached the server. */
export function isPlanRefusal(refusal: string): refusal is EntryDeletePlanRefusal {
  return (PLAN_REFUSAL_CODES as readonly string[]).includes(refusal);
}

/**
 * Each pending take's card status, by job id: what the user sees, and so what clears it.
 * 'entry_deleted' is a failed card whose entry was deleted (entryDeletedTakePurge), and
 * 'entry_deleting' one whose entry carries a delete stamp (isEntryDeletingCard).
 */
export type PendingTakeStatus = PendingTranscription['status'] | 'entry_deleted' | 'entry_deleting';

/** What the plan calls a pending-take card: its status, or the refusal that failed it, by its line. */
export function pendingTakeStatusForDelete(
  take: Pick<PendingTranscription, 'status' | 'error'>,
): PendingTakeStatus {
  if (entryDeletedTakePurge(take) !== null) return 'entry_deleted';
  if (isEntryDeletingCard(take)) return 'entry_deleting';
  return take.status;
}

/** Card statuses that owe nothing: the take can never land as a new entry. */
const NOT_OWED: ReadonlySet<PendingTakeStatus> = new Set<PendingTakeStatus>(['entry_deleted', 'entry_deleting']);
export type PendingTakeStatuses = Readonly<Record<string, PendingTakeStatus>>;

export type EntryDeletePlan =
  | { proceed: true; stampedJobIds: string[]; heldJobIds: string[]; entryHeldJobIds: string[] }
  | { proceed: false; refusal: EntryDeletePlanRefusal };

export interface EntryDeleteQueueSnapshot {
  jobs: readonly TranscriptionJob[];
  mergedOwners: readonly MergedTakeOwner[];
  persistedJobsUnreadable: boolean;
  wavListingUnreadable: boolean;
  mergedOwnersUnreadable: boolean;
}

export interface EntryDeletePlanInput extends EntryDeleteQueueSnapshot {
  entryId: string;
  liveStatus: string;
  uid: string | null;
  pendingStatuses?: PendingTakeStatuses;
  /** A collection withdrawal stands for the account, so a received or transcribing take is parked. */
  collectionWithdrawn?: boolean;
  /** The entry carries a delete stamp (entries.deleting_at): a kept delete this retries. */
  deleteStamped?: boolean;
  /** The entry's submit keys, which link a held take to it (entryDeleteTakeLink). */
  entryKeys?: EntryTakeKeys;
}

/** Owned by this account, as pendingTakeCountForOwner counts it: with no account, every take is. */
function ownedBy(job: TranscriptionJob, uid: string | null, mergedOwners: readonly MergedTakeOwner[]): boolean {
  if (uid === null || !hasTakeOwner(job.uid)) return true;
  return ownerAfterMerge(job.uid, mergedOwners) === uid;
}

/** The refusal for the owed takes, led by the one only the user can clear. */
function owedRefusal(owed: readonly TranscriptionJob[], statuses: PendingTakeStatuses): EntryDeletePlanRefusal {
  const states = owed.map((job) => statuses[job.jobId]);
  if (states.some((s) => s === 'failed' || s === 'stranded')) return 'queue_owes_action';
  if (states.includes('consent')) return 'queue_owes_consent';
  return 'queue_owes_submit';
}

export function planEntryDelete(input: EntryDeletePlanInput): EntryDeletePlan {
  const deletable = deletableWhileRunning(input.liveStatus, {
    collectionWithdrawn: input.collectionWithdrawn === true,
    stamped: input.deleteStamped === true,
  });
  if (isRunningStatus(input.liveStatus) && !deletable) return { proceed: false, refusal: 'entry_running' };
  if (input.persistedJobsUnreadable || input.wavListingUnreadable || input.mergedOwnersUnreadable) {
    return { proceed: false, refusal: 'queue_unreadable' };
  }
  const statuses = input.pendingStatuses ?? {};
  const unsubmitted = input.jobs.filter(
    (job) => ownedBy(job, input.uid, input.mergedOwners) && !isAlreadySubmitted(job),
  );
  const owed = unsubmitted.filter((job) => !NOT_OWED.has(statuses[job.jobId]));
  if (owed.length > 0) return { proceed: false, refusal: owedRefusal(owed, statuses) };
  const held = unsubmitted.filter((job) => statuses[job.jobId] === 'entry_deleting');
  const keys = input.entryKeys;
  return {
    proceed: true,
    stampedJobIds: input.jobs.filter((job) => job.submittedEntryId === input.entryId).map((job) => job.jobId),
    heldJobIds: keys ? [] : held.map((job) => job.jobId),
    entryHeldJobIds: keys ? held.filter((job) => isTakeOfEntry(job, keys)).map((job) => job.jobId) : [],
  };
}
