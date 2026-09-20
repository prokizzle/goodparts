import * as Sentry from '@sentry/react-native';
import { hasCloudConsentForTake } from '../transcriptionPreference';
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
import type { Transcriber } from '../transcription/types';
import { activeUid } from './activeUid';
import { drainStepForOwnership } from './ownership';
import { notifyFailed, notifyOffline, notifyPending } from './notifications';
import { isOnlineNow, registerReconnectDrain } from './network';
import type { DrainIteration } from './types';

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

export async function cloudConsentGate(job: TranscriptionJob, transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  if (transcriber.id !== 'cloudAssemblyAI') return 'proceed';
  const consented = await hasCloudConsentForTake(job);
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  if (!consented) {
    Sentry.addBreadcrumb({
      category: 'transcription',
      level: 'info',
      message: 'take waiting for cloud consent',
      data: { jobId: job.jobId },
    });
    notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid, 'consent');
    queueRuntime.consentWaiting = new Set([...queueRuntime.consentWaiting, job.jobId]);
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  return 'proceed';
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
