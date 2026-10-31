import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';
import { gateRejectionMessage, isExpectedGateRejection } from '../../data/trial';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import {
  persistDroppedAddresseeFallback,
  persistNetworkAttempt,
  persistMergedSubjectFallback,
} from '../transcriptionPersistence';
import {
  clearServerGrantRefusals,
  countServerGrantRefusal,
  queueRuntime,
  releaseHeldTranscript,
} from '../transcriptionQueueRuntime';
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
  MAX_NETWORK_ATTEMPTS,
  classifyTranscriptionFailure,
  retryDelayMs,
  shouldRetryTranscription,
} from '../transcriptionRetryPolicy';
import { transcriptionSentryContext } from '../transcription/transcribeDiagnostics';
import {
  TranscribeOwnershipMismatchError,
} from '../transcription/cloudAssemblyAI';
import { CloudVoicePausedError } from '../transcription/cloudAssemblyAIParse';
import { holdForServerCloudVoicePause } from './cloudVoicePause';
import { normalizeRecordingError } from '../recordingUtils';
import { LETTER_COPY } from '../../components/letter/letterCopy';
import {
  asServerGrantRefusal,
  dropServerRejectedGrant,
  isCollectionGrantRequired,
  ServerGrantRefusalError,
} from '../collectionGrant';
import { isEntryDeletedRefusal } from '../audioCleanupPolicy';
import { removeDeletedEntryTake } from './entryDeletedTake';
import { isEntryDeletingRefusal } from '../entryDeletingRefusal';
import { drainStepForOwnership } from './ownership';
import { deferForUnreadableAuthority, parkForConsent } from './gates';
import { notifyFailed } from './notifications';
import { registerReconnectDrain } from './network';
import { scheduleTranscriptionRetry } from './workerControl';
import type { DrainIteration } from './types';

export async function handleTranscriptionFailure(job: TranscriptionJob, raw: unknown): Promise<DrainIteration> {
  // GOO-1020: the save's server refusing for want of a recorded grant waits exactly as the app's own
  // `unknown` does: the take is deferred, transcript kept, and the drain's gate resends the grant
  // to the consent ledger before the next try. Never a failure, never a Sentry event.
  const e = asServerGrantRefusal(raw) ?? raw;
  // The transcribe function's 403 arrives already as one (cloudAssemblyAIParse). Its count is
  // cleared only when the take is resolved (persistRemoveJob) or parked below: never by another
  // failure in between, and never by the drain's own grant check succeeding, so a refusal that
  // persists always reaches the park.
  const serverRefusal = e instanceof ServerGrantRefusalError;
  // A refused grant keeps the transcript for the save's retry; any other failure starts over.
  if (!isCollectionGrantRequired(e)) releaseHeldTranscript(job.jobId);
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (isEntryDeletedRefusal(e)) return removeDeletedEntryTake(job, e);
  if (isEntryDeletingRefusal(e)) return holdEntryDeletingTake(job, e);
  if (e instanceof TranscribeOwnershipMismatchError) {
    const ownership = drainStepForOwnership(job);
    if (ownership !== 'proceed') return ownership;
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (e instanceof CloudVoicePausedError) {
    // The server switched cloud transcription off (GOO-1019) and uploaded nothing. Held, audio
    // kept, until the switch is back on: never a failure, never a Sentry event.
    const ownership = drainStepForOwnership(job);
    if (ownership !== 'proceed') return ownership;
    return holdForServerCloudVoicePause(job);
  }
  if (isCollectionGrantRequired(e)) {
    // The save's own grant check refused it (GOO-918): the grant was withdrawn, or could not be
    // read, between the drain's gate and the save. Nothing was sent, so the take waits exactly as
    // it would have at the gate, never as a failure.
    const ownership = drainStepForOwnership(job);
    if (ownership !== 'proceed') return ownership;
    // GOO-1020: the server refused this take MAX_NETWORK_ATTEMPTS times in a row although the
    // device reads its grant as fine. Retrying will not change that: the device's stale recorded
    // grant is dropped (B2), so the pending card offers the collection switch, and the take is
    // parked for the person until a fresh grant lands and resumes it. Dropped first, so the grant
    // write's resume finds nothing parked yet and cannot run the take against the old answer.
    if (serverRefusal && countServerGrantRefusal(job.jobId) >= MAX_NETWORK_ATTEMPTS) {
      clearServerGrantRefusals(job.jobId);
      await dropServerRejectedGrant(job.uid);
      return parkForConsent(job);
    }
    return e.reason === 'missing' ? parkForConsent(job) : deferForUnreadableAuthority(job);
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
    return holdRefusedLetter(job, e);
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
    gateRejectionMessage(e, Platform.OS) ?? normalizeRecordingError(e, 'Transcription failed'),
    job.uid,
  );
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}

/**
 * The server refused this take's letter addressee (GOO-786): the part or person is no longer the
 * user's, or the shape is one it will not store. The take is not saved as a plain one behind the
 * user's back, since the letter screen told them a letter was on its way (GOO-787 review). The
 * addressee is dropped durably and the take waits on its card, with a line that says it will be
 * saved as a journal entry rather than a letter. The user's Retry saves it that way, and so does the
 * next launch: startup hydration requeues every persisted job whose WAV survives, failed ones
 * included, and this one no longer carries an addressee. As with a merged subject, the audio stays
 * throughout: no letter code proves an entry row, and either path re-uploads to the same key.
 */
async function holdRefusedLetter(job: TranscriptionJob, e: unknown): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  const dropped = await persistDroppedAddresseeFallback(job.jobId);
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'holding a letter take whose addressee the server refused',
    data: { jobId: job.jobId, dropped, reason: (e as Error).message },
  });
  if (!queueRuntime.discardsInFlight.has(job.jobId)) {
    notifyFailed(
      job.jobId,
      dropped
        ? LETTER_COPY.failedRecordingAddressee
        : 'Your recording is safe, but we could not prepare it for retry. Please try again.',
      job.uid,
    );
  }
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}

/**
 * The server refused this take because its entry carries a delete stamp (GOO-1040): a delete there
 * answered 'kept', or its cancel is still owed. The entry row exists and references the upload, so
 * the audio and the WAV stay (shouldDiscardUploadedAudio keeps it), and a Retry once the stamp
 * clears re-admits that entry. A refusal working as designed, so no Sentry event. The card keeps
 * the refusal's own message, which is what names it to the delete plan (isEntryDeletingCard).
 */
async function holdEntryDeletingTake(job: TranscriptionJob, e: unknown): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'holding a take whose entry is being deleted',
    data: { jobId: job.jobId },
  });
  notifyFailed(job.jobId, normalizeRecordingError(e, 'Transcription failed'), job.uid);
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}
