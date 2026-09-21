import * as Sentry from '@sentry/react-native';
import { isExpectedGateRejection } from '../../data/trial';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import {
  persistNetworkAttempt,
  persistMergedSubjectFallback,
} from '../transcriptionPersistence';
import {
  SAVE_GATE_MESSAGE,
  queueRuntime,
} from '../transcriptionQueueRuntime';
import {
  defer as deferJob,
  fail as failJob,
  park as parkJob,
  shouldRecoverMergedSubject,
  type TranscriptionJob,
} from '../transcriptionQueue';
import {
  classifyTranscriptionFailure,
  retryDelayMs,
  shouldRetryTranscription,
} from '../transcriptionRetryPolicy';
import { transcriptionSentryContext } from '../transcription/transcribeDiagnostics';
import {
  TranscribeOwnershipMismatchError,
} from '../transcription/cloudAssemblyAI';
import { normalizeRecordingError } from '../recordingUtils';
import { drainStepForOwnership } from './ownership';
import { notifyFailed } from './notifications';
import { registerReconnectDrain } from './network';
import { scheduleTranscriptionRetry } from './workerControl';
import type { DrainIteration } from './types';

export async function handleTranscriptionFailure(job: TranscriptionJob, e: unknown): Promise<DrainIteration> {
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (e instanceof TranscribeOwnershipMismatchError) {
    const ownership = drainStepForOwnership(job);
    if (ownership !== 'proceed') return ownership;
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (shouldRecoverMergedSubject(job, e)) {
    const ownership = drainStepForOwnership(job);
    if (ownership !== 'proceed') return ownership;
    const recovered = await persistMergedSubjectFallback(job, e);
    if (!queueRuntime.discardsInFlight.has(job.jobId)) {
      notifyFailed(job.jobId, recovered
        ? 'The part or person linked to this take is no longer available after your accounts were combined. Your recording is safe. Retry without that link to finish saving it.'
        : 'Your recording is safe, but we could not prepare it for retry. Please try again.', job.uid);
    }
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  const gated = isExpectedGateRejection(e);
  if (__DEV__) {
    console.error('[goodparts] background transcription failed:', {
      jobId: job.jobId,
      message: (e as Error)?.message ?? String(e),
    });
  }
  const kind = classifyTranscriptionFailure(e, gated);
  const attempts = (job.networkAttempts ?? 0) + 1;
  if (shouldRetryTranscription(kind, attempts)) {
    Sentry.addBreadcrumb({
      category: 'transcription',
      level: 'info',
      message: 'retrying a network-shaped transcription failure',
      data: { jobId: job.jobId, attempts },
    });
    await persistNetworkAttempt(job.jobId, attempts);
    if (queueRuntime.discardsInFlight.has(job.jobId)) {
      queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
      return 'continue';
    }
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    registerReconnectDrain();
    scheduleTranscriptionRetry(retryDelayMs(attempts));
    return 'break';
  }
  if (!gated && !isSessionMismatch(e)) {
    const context = transcriptionSentryContext(e);
    Sentry.captureException(e, {
      tags: { flow: 'drainTranscriptions', ...context.tags },
      extra: context.extra,
    });
  }
  notifyFailed(
    job.jobId,
    gated ? SAVE_GATE_MESSAGE : normalizeRecordingError(e, 'Transcription failed'),
    job.uid,
  );
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}
