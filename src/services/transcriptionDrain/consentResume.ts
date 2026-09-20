import { queueRuntime } from '../transcriptionQueueRuntime';
import { enqueue, resumeCandidates } from '../transcriptionQueue';
import { activeUid } from './activeUid';
import { notifyPending } from './notifications';
import { drainTranscriptions } from './drainLoop';

/**
 * Re-queue the takes the drain parked for want of consent (GOO-654), after a consent write. Only the
 * live account's, and never one being discarded or held by the worker (see resumeCandidates); the
 * rest stay remembered for a later grant, and a session resume re-checks them regardless. The drain
 * asks again, so a grant that does not cover a take parks it again rather than sending it.
 */
export async function resumeConsentWaitingTakes(): Promise<void> {
  const uid = activeUid();
  if (!uid || queueRuntime.consentWaiting.size === 0) return;
  const heldJobId = queueRuntime.workerJob?.jobId ?? null;
  const resumed = resumeCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight, heldJobId).filter((job) =>
    queueRuntime.consentWaiting.has(job.jobId),
  );
  if (resumed.length === 0) return;
  const resumedIds = new Set(resumed.map((job) => job.jobId));
  queueRuntime.consentWaiting = new Set([...queueRuntime.consentWaiting].filter((jobId) => !resumedIds.has(jobId)));
  for (const job of resumed) {
    notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
    queueRuntime.queueState = enqueue(queueRuntime.queueState, job);
  }
  void drainTranscriptions();
}
