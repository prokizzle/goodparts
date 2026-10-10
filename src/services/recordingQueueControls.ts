/** Session-facing controls for the durable transcription queue. */

import * as Sentry from '@sentry/react-native';
import {
  adoptOwnerlessJobs,
  enqueue,
  fail as failJob,
  liveConsentWaitingIds,
  pendingTakeCountForOwner,
} from './transcriptionQueue';
import { resolvedPendingTakeCount } from './transcriptionQueueStartup';
import {
  discardJobArtifacts,
  discardRestoredCardMessage,
  isQueued,
  planRetry,
  type DiscardOutcome,
  type RetryOutcome,
} from './transcriptionDiscard';
import type { MergedTakeOwner } from './mergedTakeOwners';
import {
  persistMergedOwners,
  recordMergedTakeOwner,
  restampAndAdoptOnPersistChain,
} from './recordingMergedOwners';
import { ensureTranscriptionStartup, resumeTranscriptionForSession } from './recordingTranscriptionStartup';
import { queueRuntime } from './transcriptionQueueRuntime';
import {
  persistMarkSubmitted,
  persistNetworkAttempt,
  persistRemoveJob,
  serializePersist,
  deleteWav,
  writePersistedJobs,
} from './transcriptionPersistence';
import {
  activeUid,
  abortWorkerJob,
  drainTranscriptions,
  notifyFailed,
  notifyPending,
  workerReleased,
} from './transcriptionDrain';
import { wavPathForJob } from './recordingPaths';
import { reownOwedEntryDeleteCancels } from './entryDeleteOwedCancels';

export async function markJobSubmitted(jobId: string, entryId: string): Promise<void> {
  await persistMarkSubmitted(jobId, entryId);
}

/**
 * How many takes are still on this device without an entry row of their own —
 * queued, mid-transcription, or failed and awaiting Retry.
 *
 * Exposed for the sign-in guard (GOO-354). A queued take is invisible to any
 * server-side count because no `entries` row exists yet, and it is more fragile
 * than one that does: the WAV is on disk and the job carries the uid that recorded
 * it, so a session switch leaves `isDrainableBy` rejecting it forever.
 *
 * Only counts takes owned by this session (including proven merged owners). Other
 * accounts' parked takes remain on disk and get a discard-only card, but must not
 * force an unrelated sign-in to merge or refuse.
 */
export async function pendingTakeCount(): Promise<number | null> {
  // Await the startup sweep first. `queueRuntime.persistedJobs` is empty until it hydrates from
  // AsyncStorage, so reading it early reports zero takes on a device that has
  // several — and zero is exactly the answer that lets the sign-in proceed. The
  // sweep is memoized, so this is a no-op once it has run.
  await ensureTranscriptionStartup();
  // null, not 0, when the durable set could not be read. A storage or parse failure
  // leaves `queueRuntime.persistedJobs` empty, which is indistinguishable from a device with no
  // takes — and answering 0 there waves through the exact session switch this count
  // exists to stop.
  const uid = activeUid();
  return resolvedPendingTakeCount(
    pendingTakeCountForOwner(queueRuntime.persistedJobs, uid, queueRuntime.mergedOwners),
    queueRuntime.persistedJobsUnreadable,
    queueRuntime.wavListingUnreadable,
    // The owner filter above resolves through the merged-owner list, so an unreadable list is a
    // hole in this count exactly like an unreadable queue: it hides a take a proven merge already
    // made this account's, and the 0 that leaves is the answer that lets the switch through.
    queueRuntime.mergedOwnersUnreadable,
  );
}

/** Count durable consent-waiting takes owned by the active account. */
export async function consentWaitingTakeCount(): Promise<number> {
  await ensureTranscriptionStartup();
  return liveConsentWaitingIds(queueRuntime.consentWaiting, queueRuntime.persistedJobs, activeUid()).length;
}

export async function retryTranscription(jobId: string): Promise<RetryOutcome> {
  const before = planRetry(jobId, queueRuntime.persistedJobs, queueRuntime.discardsInFlight);
  if (before.outcome !== 'retrying') return reportUnretried(jobId, before.outcome);
  // A manual Retry is the user deciding to try again, so it gets a fresh network
  // budget. Without the reset, a take whose automatic retries were already spent
  // would fail terminally on the very next blip, every time it was retried.
  await persistNetworkAttempt(jobId, 0);
  // Decided again after the await. A discard confirmed on this card while the reset was being
  // written holds the take now, and re-enqueueing it would hand the worker a take being deleted.
  const plan = planRetry(jobId, queueRuntime.persistedJobs, queueRuntime.discardsInFlight);
  if (plan.outcome !== 'retrying') return reportUnretried(jobId, plan.outcome);
  const { job } = plan;
  queueRuntime.queueState = enqueue(queueRuntime.queueState, { ...job, networkAttempts: 0 });
  notifyPending(job);
  void drainTranscriptions();
  return 'retrying';
}

/** A retry that found no record is reported: a card should not outlive its record. */
function reportUnretried<T extends Exclude<RetryOutcome, 'retrying'>>(jobId: string, outcome: T): T {
  if (outcome === 'missing') {
    try {
      Sentry.captureException(new Error(`retryTranscription: no persisted job for ${jobId}`), {
        tags: { flow: 'retryTranscription' },
      });
    } catch {
      // Telemetry must not change a retry result.
    }
  }
  return outcome;
}

/**
 * Discard a failed job: drop it from the runtime queue + durable set and delete
 * its WAV. (The store drops the pending card via resolvePendingTranscription.)
 *
 * Resolves 'discarded' only when BOTH the WAV and the durable record are gone. The pending card
 * is the take's only Retry/Discard surface, so the caller keeps it otherwise. The WAV goes first
 * and the order lives in discardJobArtifacts, where it is tested: a failed delete leaves the take
 * whole and Retry still finds its record, and a record write that fails after the WAV is gone
 * is reported as 'record-kept'. A second Discard finishes that, and the next launch purges it.
 *
 * The take is gated from the first synchronous line until the discard settles: Retry and the
 * session resume leave it alone, and a worker already holding it (because a Retry got there first)
 * lets go before its next irreversible step, which the discard waits for before deleting. A
 * second call for the same take joins the first, so the gate cannot end while one still runs.
 */
export function discardTranscription(jobId: string): Promise<DiscardOutcome> {
  const running = queueRuntime.discardsInFlight.get(jobId);
  if (running) return running;
  // Both read before failJob takes the job out of the queue; see discardRestoredCardMessage.
  const wasQueued = isQueued(queueRuntime.queueState, jobId);
  const ownerUid = queueRuntime.persistedJobs.find((j) => j.jobId === jobId)?.uid;
  queueRuntime.queueState = failJob(queueRuntime.queueState, jobId);
  const run = discardJobArtifacts(jobId, queueRuntime.persistedJobs, {
    workerReleased,
    deleteWav,
    removeRecord: persistRemoveJob,
    wavPathForJob,
  })
    .then((outcome) => {
      const restored = discardRestoredCardMessage(outcome, wasQueued);
      if (restored) notifyFailed(jobId, restored, ownerUid);
      return outcome;
    })
    .finally(() => {
      const next = new Map(queueRuntime.discardsInFlight);
      next.delete(jobId);
      queueRuntime.discardsInFlight = next;
    });
  queueRuntime.discardsInFlight = new Map(queueRuntime.discardsInFlight).set(jobId, run);
  // After the gate is set, so a worker whose request this drops finds the discard when it lands.
  abortWorkerJob(jobId);
  return run;
}

/**
 * Re-owns the takes still queued under a merged anonymous account to the account its journal moved
 * into (GOO-526). Called by auth.ts, only with a pair `mergedTakeOwnerFor` proved.
 *
 * The pair goes into memory at once, so a take stopped from here on is stamped with the new owner,
 * and a card the drain reports for a stale copy still reaches the user. The queue's re-stamp and the
 * resumes that give the takes their cards run in the background. The promise is the durable write of
 * the pair: false when it did not land, or when the pair conflicts with a recorded merge (one
 * destination per source, one hop), which leaves the takes as they are. Never rejects.
 */
export function adoptMergedTakes(owner: MergedTakeOwner): Promise<boolean> {
  if (!recordMergedTakeOwner(owner)) return Promise.resolve(false);
  // The merge moved the anonymous account's entries, a stamped one included (GOO-1040).
  reownOwedEntryDeleteCancels(owner);
  void restampAndResume();
  return persistMergedOwners();
}

/** The background re-stamp/resume is intentionally best effort; the durable merge pair is retried separately. */
async function restampAndResume(): Promise<void> {
  try {
    await ensureTranscriptionStartup();
    await restampAndAdoptOnPersistChain(null);
    const held = queueRuntime.workerJob?.jobId ?? null;
    await resumeTranscriptionForSession();
    if (held === null) return;
    await workerReleased(held);
    await resumeTranscriptionForSession();
  } catch (e) {
    try {
      Sentry.captureException(e, { tags: { flow: 'adoptMergedTakes' } });
    } catch {
      // Background queue recovery must not reject on telemetry failures.
    }
  }
}

/**
 * Stamps every ownerless take with `uid`, the anonymous account a merge claim is being minted from,
 * before the sign-in switches away from it (GOO-526). A take recorded with no session at all would
 * otherwise be adopted by whichever account resumes next, even when the merge is never proven;
 * stamped, it moves only with that account's other takes. A failed write keeps the stamp in memory,
 * where the sign-in that follows needs it, and later writes carry it to disk.
 */
export async function adoptOwnerlessTakesFor(uid: string): Promise<void> {
  await ensureTranscriptionStartup();
  await serializePersist(async () => {
    const queued = adoptOwnerlessJobs(queueRuntime.queueState.queue, uid);
    if (queued !== queueRuntime.queueState.queue) queueRuntime.queueState = { ...queueRuntime.queueState, queue: queued };
    const next = adoptOwnerlessJobs(queueRuntime.persistedJobs, uid);
    if (next === queueRuntime.persistedJobs) return;
    queueRuntime.persistedJobs = next;
    await writePersistedJobs(next);
  });
}
