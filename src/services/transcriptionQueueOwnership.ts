/**
 * Ownership rules for durable transcription jobs.
 *
 * Kept separate from FIFO state transitions so sign-in, merge recovery, and the drain use the
 * same ownership vocabulary without making queue mechanics depend on account lifecycle details.
 */
import { ownerAfterMerge, type MergedTakeOwner } from './mergedTakeOwners';
import type { QueueState, TranscriptionJob } from './transcriptionQueue';

/**
 * Whether this take's `uid` names an owner at all.
 *
 * A take can be ownerless in three spellings: the field is absent (persisted by a build from
 * before it existed), explicitly null, or an empty string. Every rule that asks the question has
 * to give the same answer, or a take is ownerless to one and foreign to another — which is how
 * the sign-in safety count came to skip the very legacy takes {@link adoptOwnerlessJobs} then
 * adopts into whichever account just signed in (GOO-591).
 */
export function hasTakeOwner(uid: TranscriptionJob['uid']): uid is string {
  return typeof uid === 'string' && uid.length > 0;
}

/**
 * Count only takes this session would strand by switching to another account.
 *
 * With no active account every durable job counts conservatively. An ownerless take counts in
 * every spelling: `adoptOwnerlessJobs` would give it to the next account, so omitting it would
 * let sign-in skip the guard and then adopt that recording (GOO-591).
 */
export function pendingTakeCountForOwner(
  jobs: readonly TranscriptionJob[],
  uid: string | null,
  mergedOwners: readonly MergedTakeOwner[],
): number {
  return uid === null
    ? jobs.length
    : jobs.filter((job) => !hasTakeOwner(job.uid) || ownerAfterMerge(job.uid, mergedOwners) === uid)
        .length;
}

/**
 * Whether the worker may transcribe and submit this job right now.
 *
 * A foreign job is never eligible, rather than purging it on sign-out: the app may be holding
 * that WAV for its owner to retry. Ownership is assigned once at hydrate by
 * `adoptOwnerlessJobs`; this predicate refuses unknown owners instead of silently assigning the
 * current session. A signed-out session drains nothing.
 */
export function isDrainableBy(
  job: Pick<TranscriptionJob, 'uid'>,
  currentUid: string | null,
): boolean {
  if (!currentUid) return false;
  if (!hasTakeOwner(job.uid)) return false;
  return job.uid === currentUid;
}

/** What the drain should do when a long-running step finishes under a different session. */
export type JobOwnershipAction = 'proceed' | 'park' | 'defer';

/**
 * Re-check ownership after a long await. Transcription and upload can outlast a sign-out, and a
 * cross-account submission is irreversible; parking retains the WAV for its true owner.
 */
export function jobOwnershipAction(
  jobUid: TranscriptionJob['uid'],
  currentUid: string | null,
): JobOwnershipAction {
  if (!currentUid) return 'defer';
  if (!isDrainableBy({ uid: jobUid }, currentUid)) return 'park';
  return 'proceed';
}

/**
 * Stamp legacy ownerless jobs at hydrate and before a merge claim is minted via
 * `adoptOwnerlessTakesFor`, retaining the old upgrade behaviour without allowing later session
 * changes to claim newly recorded takes. A sign-out during the upgrade window can still adopt one
 * pre-field take, exactly as the old queue did; all new takes are stamped when recorded. Preserve
 * array identity when no job changes to avoid a needless write.
 */
export function adoptOwnerlessJobs(
  jobs: TranscriptionJob[],
  currentUid: string | null,
): TranscriptionJob[] {
  if (!currentUid) return jobs;
  if (!jobs.some((job) => !hasTakeOwner(job.uid))) return jobs;
  return jobs.map((job) => (hasTakeOwner(job.uid) ? job : { ...job, uid: currentUid }));
}

/**
 * Re-own the jobs of every proven merge source, preserving their original owner as consent
 * provenance (GOO-526, GOO-654). Only an exact source uid moves; submission state, retries,
 * subject and timestamps stay intact so a post-submit handoff cannot submit again. A second pass
 * is a no-op and an unowned legacy job remains for hydrate to adopt.
 */
export function restampMergedJobs(
  jobs: TranscriptionJob[],
  owners: readonly MergedTakeOwner[],
): TranscriptionJob[] {
  if (!jobs.some((job) => ownerAfterMerge(job.uid, owners) !== job.uid)) return jobs;
  return jobs.map((job) => {
    if (!hasTakeOwner(job.uid)) return job;
    const uid = ownerAfterMerge(job.uid, owners);
    return uid === job.uid ? job : { ...job, uid, mergedFrom: job.uid };
  });
}

/**
 * Apply {@link restampMergedJobs} to runtime and durable snapshots together. The runtime copy can
 * be deferred and therefore cannot rely on a later durable resume to be replaced; keep its
 * `activeId` untouched and preserve each snapshot identity when nothing moved.
 */
export function restampMergedSnapshots(
  queue: QueueState,
  persisted: TranscriptionJob[],
  owners: readonly MergedTakeOwner[],
): { queue: QueueState; persisted: TranscriptionJob[]; changed: boolean } {
  const nextPersisted = restampMergedJobs(persisted, owners);
  const nextJobs = restampMergedJobs(queue.queue, owners);
  return {
    queue: nextJobs === queue.queue ? queue : { ...queue, queue: nextJobs },
    persisted: nextPersisted,
    changed: nextPersisted !== persisted || nextJobs !== queue.queue,
  };
}
