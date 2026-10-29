import { cloudConsentFor } from '../cloudConsentState';
import { cachedTranscriptionPreference } from '../transcriptionPreference';
import { heldFromRequeue, queueRuntime } from '../transcriptionQueueRuntime';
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
  const resumed = resumeCandidates(queueRuntime.persistedJobs, uid, heldFromRequeue(), heldJobId).filter((job) =>
    queueRuntime.consentWaiting.has(job.jobId),
  );
  if (resumed.length === 0) return;
  const resumedIds = new Set(resumed.map((job) => job.jobId));
  queueRuntime.consentWaiting = new Set([...queueRuntime.consentWaiting].filter((jobId) => !resumedIds.has(jobId)));
  for (const job of resumed) {
    notifyPending(job);
    queueRuntime.queueState = enqueue(queueRuntime.queueState, job);
  }
  void drainTranscriptions();
}

/** The account whose recorded grant last woke the drain; a write that leaves it recorded wakes nothing more. */
let wokenForRecordedGrant: string | null = null;

/**
 * Wakes the drain when the live account's collection grant becomes recorded (GOO-1020). A take the
 * gate deferred on `unknown` (the server had not recorded the grant yet) is not in consentWaiting,
 * and its wake budget is spent after two waits (deferForUnreadableAuthority), so without this it
 * would wait for another trigger. Run on every consent write that lands; only the write that first
 * shows the grant recorded wakes the drain, which retries the deferred takes at the head of the queue.
 */
export function retryTakesOnRecordedGrant(): void {
  const uid = activeUid();
  const recorded = uid !== null && cloudConsentFor(cachedTranscriptionPreference(), uid)?.recorded === true;
  const recordedNow = recorded ? uid : null;
  const newlyRecorded = recordedNow !== null && recordedNow !== wokenForRecordedGrant;
  wokenForRecordedGrant = recordedNow;
  if (newlyRecorded && queueRuntime.queueState.queue.length > 0) void drainTranscriptions();
}
