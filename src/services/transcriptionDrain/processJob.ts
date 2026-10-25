import * as Sentry from '@sentry/react-native';
import {
  isAdmissibleTranscript,
  TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE,
} from '../transcriptAdmission';
import { createEntryAudioUploadUrl } from '../../supabase/journal';
import { withTimeout } from '../recordingAsync';
import {
  deleteWav,
  persistRemoveJob,
} from '../transcriptionPersistence';
import {
  UPLOAD_TIMEOUT_MS,
  queueRuntime,
  releaseHeldTranscript,
} from '../transcriptionQueueRuntime';
import {
  addresseeForJob,
  complete,
  defer as deferJob,
  fail as failJob,
  isAlreadySubmitted,
  storageObjectKey,
  subjectForJob,
  type TranscriptionJob,
} from '../transcriptionQueue';
import { shouldUseAsyncTranscription } from '../transcription/asyncTranscriptionState';
import { shouldDiscardUploadedAudio } from '../audioCleanupPolicy';
import type { Transcriber } from '../transcription/types';
import { getActiveTranscriber } from './transcriberResolver';
import { drainStepForOwnership } from './ownership';
import {
  notifyAlreadySubmitted,
  notifyAudioUploaded,
  notifyFailed,
  notifyTranscribed,
} from './notifications';
import { discardUploadedAudio, uploadWavFile } from './audioUpload';
import { collectionGate, cloudOfflineGate, prepareTranscriber, sessionGateForJob } from './gates';
import { cloudVoicePausedGate, noteCloudVoiceAccepted } from './cloudVoicePause';
import { handleTranscriptionFailure } from './handleDrainError';
import type { DrainIteration } from './types';
import { reportedRouteFor, type ReportedAudioRoute } from '../entryResidency';

/**
 * Finish a job only after its entry is known to exist. The queue transition, durable-record
 * removal, and WAV cleanup must stay in this order on every successful drain path: completing
 * first releases the single-flight worker, while the durable job and local audio disappear only
 * after the entry callback has completed its resolve-after-insert handoff.
 */
async function finishAcceptedJob(job: TranscriptionJob): Promise<void> {
  queueRuntime.queueState = complete(queueRuntime.queueState, job.jobId);
  await persistRemoveJob(job.jobId);
  await deleteWav(job.wavUri);
}

/**
 * A job whose submit RPC already succeeded but queue cleanup did not finish.
 * Resolve the pending card and drop the WAV without re-transcribing or re-submitting.
 */
async function completeSubmittedJob(job: TranscriptionJob): Promise<void> {
  // Awaited, because onAlreadySubmitted reloads entries BEFORE dropping the pending
  // card — the resolve-after-insert ordering onTranscribed and onAudioUploaded already
  // follow. The dominant path here is a relaunch after a kill, where the store starts
  // empty (no persist middleware): resolving the card first would take the pending row
  // away with nothing yet in its place, so the take would blink out of the feed.
  await notifyAlreadySubmitted(job.jobId, job.uid);
  await finishAcceptedJob(job);
}

async function processAlreadySubmittedJob(job: TranscriptionJob): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  try {
    await completeSubmittedJob(job);
  } catch (e) {
    if (__DEV__) {
      console.error('[goodparts] submitted-job cleanup failed:', {
        jobId: job.jobId,
        message: (e as Error)?.message ?? String(e),
      });
    }
    Sentry.captureException(e, { tags: { flow: 'completeSubmittedJob' } });
    notifyFailed(job.jobId, 'Could not finish saving. Please try again.', job.uid);
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  }
  return 'continue';
}

async function runAsyncCloudUpload(job: TranscriptionJob, uid: string): Promise<DrainIteration> {
  let ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  const path = await withTimeout(
    (async () => {
      const target = await createEntryAudioUploadUrl(storageObjectKey(job), uid);
      const sent = await uploadWavFile(
        target.signedUrl,
        job.wavUri,
        () => queueRuntime.discardsInFlight.has(job.jobId),
      );
      return sent ? target.path : null;
    })(),
    UPLOAD_TIMEOUT_MS,
    'Upload timed out. Please try again.',
  );
  if (path === null || queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  try {
    await notifyAudioUploaded(path, job.durationSec, job.promptId, job.jobId, subjectForJob(job), uid, addresseeForJob(job));
  } catch (e) {
    if (shouldDiscardUploadedAudio(e)) {
      await discardUploadedAudio(path);
    }
    throw e;
  }
  await finishAcceptedJob(job);
  return 'continue';
}

async function purgeInadmissibleTranscript(job: TranscriptionJob): Promise<DrainIteration> {
  const thinOwnership = drainStepForOwnership(job);
  if (thinOwnership !== 'proceed') return thinOwnership;
  const wavGone = await deleteWav(job.wavUri);
  const recordGone = wavGone ? await persistRemoveJob(job.jobId) : false;
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  notifyFailed(
    job.jobId,
    wavGone
      ? recordGone
        ? TRANSCRIPT_TOO_SHORT_MESSAGE
        : TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE
      : TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE,
    job.uid,
  );
  return 'continue';
}

async function submitLocalTranscript(
  job: TranscriptionJob,
  uid: string,
  text: string,
  audioRoute: ReportedAudioRoute | null,
): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  queueRuntime.heldTranscripts = new Map([...queueRuntime.heldTranscripts, [job.jobId, text]]);
  queueRuntime.heldTranscriptRoutes = new Map([...queueRuntime.heldTranscriptRoutes, [job.jobId, audioRoute]]);
  await notifyTranscribed(
    text,
    job.durationSec,
    job.promptId,
    job.jobId,
    storageObjectKey(job),
    subjectForJob(job),
    uid,
    addresseeForJob(job),
    job.mergedFrom,
    audioRoute,
  );
  releaseHeldTranscript(job.jobId);
  await finishAcceptedJob(job);
  return 'continue';
}

async function runLocalTranscription(
  job: TranscriptionJob,
  uid: string,
  transcriber: Transcriber,
  discardSignal: AbortSignal,
): Promise<DrainIteration> {
  const text = await transcriber.transcribe(job.wavUri, {
    language: 'en',
    signal: discardSignal,
    expectedUid: uid,
  });
  // A cloud transcript came back, so the transcribe function is answering: a pause episode is over.
  if (transcriber.id === 'cloudAssemblyAI') noteCloudVoiceAccepted();
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (!isAdmissibleTranscript(text)) {
    return purgeInadmissibleTranscript(job);
  }
  return submitLocalTranscript(job, uid, text, reportedRouteFor(transcriber.id));
}

async function runTranscriptionAttempt(
  job: TranscriptionJob,
  uid: string,
  transcriber: Transcriber,
  discardSignal: AbortSignal,
): Promise<DrainIteration> {
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    releaseHeldTranscript(job.jobId);
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  try {
    const held = queueRuntime.heldTranscripts.get(job.jobId);
    if (held !== undefined) {
      // Set with the held text, so it names the transcriber that produced it.
      return await submitLocalTranscript(job, uid, held, queueRuntime.heldTranscriptRoutes.get(job.jobId) as ReportedAudioRoute | null);
    }
    if (
      shouldUseAsyncTranscription({
        engine: transcriber.id,
        durationSec: job.durationSec,
      })
    ) {
      return await runAsyncCloudUpload(job, uid);
    }
    return await runLocalTranscription(job, uid, transcriber, discardSignal);
  } catch (e) {
    return handleTranscriptionFailure(job, e);
  }
}

async function resolveTranscriberForJob(job: TranscriptionJob): Promise<{ transcriber: Transcriber } | DrainIteration> {
  let transcriber = getActiveTranscriber();
  const gatedTranscriberId = transcriber.id;

  const consent = await collectionGate(job, transcriber);
  if (consent !== 'proceed') return consent;

  // The cloud_voice kill switch (GOO-1019) before connectivity: a paused take is held as
  // 'paused' whether or not the device is online, since the network coming back does not unpause it.
  const paused = await cloudVoicePausedGate(job, transcriber);
  if (paused !== 'proceed') return paused;

  const offline = await cloudOfflineGate(job, transcriber);
  if (offline !== 'proceed') return offline;

  transcriber = getActiveTranscriber();
  if (transcriber.id !== gatedTranscriberId) {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }

  const prepared = await prepareTranscriber(job, transcriber);
  if (prepared !== 'proceed') return prepared;

  return { transcriber };
}

export async function processDrainJob(job: TranscriptionJob, discardSignal: AbortSignal): Promise<DrainIteration> {
  const session = sessionGateForJob(job);
  if (session === 'continue' || session === 'break') return session;
  const { uid } = session;

  if (isAlreadySubmitted(job)) {
    return processAlreadySubmittedJob(job);
  }

  const resolved = await resolveTranscriberForJob(job);
  if (resolved === 'continue' || resolved === 'break') return resolved;

  return runTranscriptionAttempt(job, uid, resolved.transcriber, discardSignal);
}
