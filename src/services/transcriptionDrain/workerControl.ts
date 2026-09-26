import { queueRuntime } from '../transcriptionQueueRuntime';
import { drainTranscriptions } from './drainLoop';

/**
 * Wake the worker after a network failure's backoff.
 *
 * Deliberately separate from {@link registerReconnectDrain}, which only fires on a
 * connectivity TRANSITION and so never fires for a failure that happened while the
 * device stayed nominally online — the exact shape of GOODPARTS-IOS-16, where the
 * request never left the device but the network never went down.
 *
 * The newest request wins, replacing any timer already pending. Keeping the first
 * instead would break the backoff whenever the two recoveries interleave: a reconnect
 * re-drain that fails again asks for the LONGER next delay, and an earlier timer still
 * standing would fire well before it — spending the whole budget in a few seconds when
 * the point of the budget is to span the ~22 second recovery seen in production.
 * Only one job is ever waiting (the drain breaks after deferring), so the most recent
 * request is always the most current view of that job's remaining budget.
 */
export function scheduleTranscriptionRetry(delayMs: number): void {
  if (queueRuntime.retryTimer) clearTimeout(queueRuntime.retryTimer);
  queueRuntime.retryTimer = setTimeout(() => {
    queueRuntime.retryTimer = null;
    void drainTranscriptions();
  }, delayMs);
}

/** Hold a job for the worker. The signal is aborted when a discard is confirmed on it. */
export function holdWorkerJob(jobId: string): AbortSignal {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = new AbortController();
  queueRuntime.workerJob = { jobId, released, release, controller };
  return controller.signal;
}

/**
 * Abort the held job's signal when it is this take. The cloud engine passes the signal to its
 * request, so a take discarded before the send is not sent, and a request already in flight is
 * dropped instead of the discard waiting on it (a stalled request has no timeout of its own).
 */
export function abortWorkerJob(jobId: string): void {
  if (queueRuntime.workerJob?.jobId === jobId) queueRuntime.workerJob.controller.abort();
}

/**
 * The held job's signal when the worker holds this take, else undefined. For the steps the worker
 * runs through `TranscriptionCallbacks`, which carry the job id but not the signal: the provider's
 * saves read it here, so a purchase-sync wait ends when the take is discarded (GOO-764).
 */
export function workerJobSignal(jobId: string): AbortSignal | undefined {
  return queueRuntime.workerJob?.jobId === jobId ? queueRuntime.workerJob.controller.signal : undefined;
}

export function releaseWorkerJob(): void {
  const held = queueRuntime.workerJob;
  queueRuntime.workerJob = null;
  held?.release();
}

export function workerReleased(jobId: string): Promise<void> {
  return queueRuntime.workerJob?.jobId === jobId ? queueRuntime.workerJob.released : Promise.resolve();
}
