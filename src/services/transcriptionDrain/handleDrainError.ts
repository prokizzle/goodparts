import * as Sentry from '@sentry/react-native';
import { gateRejectionMessage, isExpectedGateRejection } from '../../data/trial';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import {
  persistDroppedAddresseeFallback,
  persistNetworkAttempt,
  persistMergedSubjectFallback,
} from '../transcriptionPersistence';
import { queueRuntime } from '../transcriptionQueueRuntime';
import {
  addresseeForJob,
  defer as deferJob,
  fail as failJob,
  park as parkJob,
  shouldDropLetterAddressee,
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
  if (shouldDropLetterAddressee(e) && addresseeForJob(job) !== null) {
    return dropLetterAddresseeAndRetry(job, e);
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
    gateRejectionMessage(e) ?? normalizeRecordingError(e, 'Transcription failed'),
    job.uid,
  );
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}

/**
 * The server refused this take's letter addressee (GOO-786): the part or person is no longer the
 * user's, or the shape is one it will not store. The recording is what matters, so the addressee is
 * dropped durably and the take goes straight back to the head of the queue to save as a plain take.
 * Never a loop: the retried job carries no addressee, so it cannot reach this branch again. The
 * uploaded audio was kept (no letter code proves no entry row), and the retry re-uploads to the
 * same key.
 */
async function dropLetterAddresseeAndRetry(job: TranscriptionJob, e: unknown): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  const dropped = await persistDroppedAddresseeFallback(job.jobId);
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'saving a letter take without the addressee the server refused',
    data: { jobId: job.jobId, dropped, reason: (e as Error).message },
  });
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (dropped) {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  notifyFailed(job.jobId, 'Your recording is safe, but we could not prepare it for retry. Please try again.', job.uid);
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}
