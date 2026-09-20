import { queueRuntime } from '../transcriptionQueueRuntime';
import {
  defer as deferJob,
  jobOwnershipAction,
  park as parkJob,
  type JobOwnershipAction,
  type TranscriptionJob,
} from '../transcriptionQueue';
import { activeUid } from './activeUid';
import type { DrainIteration } from './types';

/** Re-check ownership after a long await; see jobOwnershipAction. */
export function ownershipBeforeSubmit(job: TranscriptionJob): JobOwnershipAction {
  return jobOwnershipAction(job.uid, activeUid());
}

/**
 * Apply a post-await ownership decision. Mutates queueRuntime.queueState when the job must be parked or
 * deferred instead of submitted under the wrong account.
 */
export function guardOwnershipBeforeSubmit(job: TranscriptionJob): 'proceed' | 'parked' | 'deferred' {
  const action = ownershipBeforeSubmit(job);
  if (action === 'defer') {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'deferred';
  }
  if (action === 'park') {
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'parked';
  }
  return 'proceed';
}

export function drainStepForOwnership(job: TranscriptionJob): 'proceed' | DrainIteration {
  const ownership = guardOwnershipBeforeSubmit(job);
  if (ownership === 'deferred') return 'break';
  if (ownership === 'parked') return 'continue';
  return 'proceed';
}
