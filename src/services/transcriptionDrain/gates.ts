import * as Sentry from '@sentry/react-native';
import { hasCloudConsentForTake } from '../transcriptionPreference';
import { flushConsentOutbox } from '../consentLedger';
import { withTimeout } from '../recordingAsync';
import {
  CONTEXT_READY_TIMEOUT_MS,
  queueRuntime,
} from '../transcriptionQueueRuntime';
import {
  defer as deferJob,
  fail as failJob,
  isDrainableBy,
  park as parkJob,
  type TranscriptionJob,
} from '../transcriptionQueue';
import { shouldQueueForLater } from '../transcriptionOfflineState';
import { MAX_NETWORK_ATTEMPTS, retryDelayMs } from '../transcriptionRetryPolicy';
import type { Transcriber } from '../transcription/types';
import { activeUid } from './activeUid';
import { drainStepForOwnership } from './ownership';
import { notifyFailed, notifyOffline, notifyPending } from './notifications';
import { isOnlineNow, registerReconnectDrain } from './network';
import { scheduleTranscriptionRetry } from './workerControl';
import type { DrainIteration } from './types';

/**
 * Consecutive drains that could not read the withdrawal authority, counted since the last time
 * it answered at all. Sizes the wake below, and bounds it.
 *
 * Counted per OUTAGE rather than per take, because the authority is one backend read shared by
 * every queued take: when it is down they all fail together, and a single readable answer means
 * it is back for all of them. Module-local because nothing outside this gate reads it.
 */
let consentAuthorityFailures = 0;

export function sessionGateForJob(job: TranscriptionJob): { uid: string } | DrainIteration {
  const uid = activeUid();
  if (!uid) {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'break';
  }
  if (!isDrainableBy(job, uid)) {
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  return { uid };
}

/**
 * The collection gate (GOO-654, GOO-918), for EVERY engine: an on-device transcript is journal text
 * the save sends to our servers just as a cloud one is, so a take without its owner's grant never
 * transcribes or uploads. It parks until a grant lands, or defers while the grant cannot be checked.
 * `_transcriber` is kept so the gate's call site still reads as one step of resolving the engine.
 */
export async function collectionGate(job: TranscriptionJob, _transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  // GOO-893: a take is a cue to send its owner's grant to the server consent ledger if it is still
  // unacknowledged. Not awaited: an upload never waits on the ledger (decision 003).
  void flushConsentOutbox(job.uid);
  // hasCloudConsentForTake answers false for BOTH "this take has no consent" and "the
  // withdrawal authority could not be read" (fail-closed). Only the second is retryable, and
  // the two need different queue outcomes, so the reason is captured rather than inferred.
  let authorityUnreadable = false;
  const consented = await hasCloudConsentForTake(job, () => {
    authorityUnreadable = true;
  });
  // Any answer at all — granted, or an honest "no consent" — means the outage is over, so the
  // next one starts from a full wake budget. Not while this take holds a transcript its save could
  // not check the grant for: the gate's read succeeding says nothing about the save's, and refilling
  // the budget there would wake the drain forever (GOO-918 review).
  if (!authorityUnreadable && !queueRuntime.heldTranscripts.has(job.jobId)) consentAuthorityFailures = 0;
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  if (consented) return 'proceed';
  if (authorityUnreadable) return deferForUnreadableAuthority(job);
  return parkForConsent(job);
}

/**
 * A take refused because the server could not be asked is waiting on the backend, not on the user —
 * so it takes the same shape as cloudOfflineGate: DEFER (the job stays at the head of the runtime
 * queue) and break, with a wake armed. Parking it here instead would drop it out of queueState, and a
 * wake's drainTranscriptions() -> startNext() would then find nothing to re-check, leaving the take
 * stuck once the wake had fired its one time. It is deliberately NOT added to consentWaiting either:
 * nothing about a consent write unblocks it, and counting it there would report it to the user as
 * waiting for a decision it is not waiting for.
 */
export function deferForUnreadableAuthority(job: TranscriptionJob): DrainIteration {
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'take deferred: withdrawal authority unreadable',
    data: { jobId: job.jobId },
  });
  notifyOffline(job.jobId, job.uid);
  queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
  // BOTH wakes, for the reason handleTranscriptionFailure arms both: the listener fires only on
  // a connectivity TRANSITION, and neither reachable shape of this failure produces one. The
  // authority read is a Supabase call that fails with the device nominally online, and on a
  // build whose ExpoNetwork native module is missing (GOODPARTS-IOS-P, see expoNetwork.ts)
  // loadNetwork() returns null so registerReconnectDrain() arms nothing at all. The timer is
  // the wake that does not depend on the radio; it shares queueRuntime.retryTimer, which
  // scheduleTranscriptionRetry replaces rather than stacks.
  registerReconnectDrain();
  consentAuthorityFailures += 1;
  // The wake re-runs this gate, it never skips it: an unreadable authority must be asked
  // again, never assumed. Same budget as a network-shaped transcribe failure (two waits, 5s
  // then 20s) because it is the same class of transient backend unavailability. Spending it
  // resolves nothing — unlike that path this one never fails the take, it just stops polling
  // and leaves it deferred, where a new recording, a Retry, a relaunch or a real reconnect
  // still re-checks it.
  if (consentAuthorityFailures < MAX_NETWORK_ATTEMPTS) {
    scheduleTranscriptionRetry(retryDelayMs(consentAuthorityFailures));
  }
  return 'break';
}

/**
 * Ordinary missing consent stays parked: only a consent write can unblock it, and
 * resumeConsentWaitingTakes re-admits it from consentWaiting when one lands. The pending card shows
 * the inline collection switch (PendingTakePeek).
 */
export function parkForConsent(job: TranscriptionJob): DrainIteration {
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'take waiting for cloud consent',
    data: { jobId: job.jobId },
  });
  notifyPending(job, 'consent');
  queueRuntime.consentWaiting = new Set([...queueRuntime.consentWaiting, job.jobId]);
  queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}

export async function cloudOfflineGate(job: TranscriptionJob, transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  if (
    transcriber.id !== 'cloudAssemblyAI' ||
    !shouldQueueForLater({ engine: 'cloudAssemblyAI', online: await isOnlineNow() })
  ) {
    return 'proceed';
  }
  notifyOffline(job.jobId, job.uid);
  queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
  registerReconnectDrain();
  return 'break';
}

export async function prepareTranscriber(job: TranscriptionJob, transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  let ready = true;
  try {
    await withTimeout(
      transcriber.prepare(),
      CONTEXT_READY_TIMEOUT_MS,
      'Could not start transcription. Please try again.',
    );
  } catch {
    ready = false;
  }
  if (!ready) {
    notifyFailed(job.jobId, 'Could not start transcription. Please try again.', job.uid);
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  return 'proceed';
}
