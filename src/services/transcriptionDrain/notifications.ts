import type { ReportedAudioRoute } from '../entryResidency';
import * as Sentry from '@sentry/react-native';
import type { ReflectSubjectRef } from '../../data/reflectSubject';
import type { UnsentLetterAddressee } from '../unsentLetterAddressee';
import { queueRuntime } from '../transcriptionQueueRuntime';
import type { TranscriptionJob } from '../transcriptionQueue';
import { TRANSCRIPTION_HANDLER_UNCONFIGURED } from '../audioCleanupPolicy';
import { activeUid, cardBelongsToActiveSession } from './activeUid';

/** The fields of a job its pending card shows. */
export type PendingNotice = Pick<TranscriptionJob, 'jobId' | 'durationSec' | 'promptId' | 'createdAt' | 'uid' | 'subject'>;

type TranscriptionCallbacks = NonNullable<typeof queueRuntime.transcriptionCallbacks>;

function activeSessionCallbacks(ownerUid: TranscriptionJob['uid']): TranscriptionCallbacks | null {
  const callbacks = queueRuntime.transcriptionCallbacks;
  return callbacks && cardBelongsToActiveSession(ownerUid) ? callbacks : null;
}

function notifyActiveSession(
  ownerUid: TranscriptionJob['uid'],
  flow: string,
  notify: (callbacks: TranscriptionCallbacks) => void,
): void {
  const callbacks = activeSessionCallbacks(ownerUid);
  if (!callbacks) return;
  try {
    notify(callbacks);
  } catch (error) {
    Sentry.captureException(error, { tags: { flow } });
  }
}

async function notifyActiveSessionAsync(
  ownerUid: TranscriptionJob['uid'],
  flow: string,
  notify: (callbacks: TranscriptionCallbacks) => Promise<void>,
): Promise<void> {
  const callbacks = activeSessionCallbacks(ownerUid);
  if (!callbacks) return;
  try {
    await notify(callbacks);
  } catch (error) {
    Sentry.captureException(error, { tags: { flow } });
  }
}

export function notifyPending(
  job: PendingNotice,
  status: 'transcribing' | 'consent' | 'stranded' = 'transcribing',
): void {
  notifyActiveSession(job.uid, 'onPending', callbacks => {
    callbacks.onPending(job.jobId, job.durationSec, job.promptId, job.createdAt, status, job.subject ?? null);
  });
}

/** Surface only a generic discard option for a take owned by another account. */
export function notifyStranded(jobId: string, createdAt: number): void {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !activeUid()) return;
  try {
    cb.onPending(jobId, 0, null, createdAt, 'stranded');
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onStranded' } });
  }
}

export function notifyFailed(jobId: string, error: string, ownerUid: TranscriptionJob['uid']): void {
  notifyActiveSession(ownerUid, 'onFailed', callbacks => callbacks.onFailed(jobId, error));
}

export function notifyOffline(jobId: string, ownerUid: TranscriptionJob['uid']): void {
  notifyActiveSession(ownerUid, 'onOffline', callbacks => callbacks.onOffline(jobId));
}

export function notifyPaused(jobId: string, ownerUid: TranscriptionJob['uid']): void {
  notifyActiveSession(ownerUid, 'onPaused', callbacks => callbacks.onPaused(jobId));
}

export async function notifyTranscribed(
  text: string,
  durationSec: number,
  promptId: string | null,
  jobId: string,
  clientKey: string,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
  addressee: UnsentLetterAddressee | null,
  mergedFrom?: string,
  audioRoute?: ReportedAudioRoute | null,
): Promise<void> {
  const cb = queueRuntime.transcriptionCallbacks;
  // No callback ⇒ nothing can save this yet. Reject so the worker retains the
  // WAV + persisted meta and the job auto-retries on the next launch (once a
  // callback is wired), rather than being silently dropped.
  if (!cb) throw new Error('Transcription handler not configured');
  await cb.onTranscribed(text, durationSec, promptId, jobId, clientKey, subject, ownerUid, addressee, mergedFrom, audioRoute);
}

export async function notifyAudioUploaded(
  storagePath: string,
  durationSec: number,
  promptId: string | null,
  jobId: string,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
  addressee: UnsentLetterAddressee | null,
): Promise<void> {
  const cb = queueRuntime.transcriptionCallbacks;
  // Same reasoning as notifyTranscribed: no callback ⇒ reject so the WAV +
  // persisted meta are retained and the job auto-retries once wired, instead of
  // silently dropping a long cloud take. Thrown with the shared constant because
  // shouldDiscardUploadedAudio matches on it — this rejection happens before any
  // RPC is issued, so it's one of the cases where deleting the object is safe.
  if (!cb) throw new Error(TRANSCRIPTION_HANDLER_UNCONFIGURED);
  await cb.onAudioUploaded(storagePath, durationSec, promptId, jobId, subject, ownerUid, addressee);
}

export async function notifyAlreadySubmitted(
  jobId: string,
  ownerUid: TranscriptionJob['uid'],
): Promise<void> {
  await notifyActiveSessionAsync(ownerUid, 'onAlreadySubmitted', callbacks => callbacks.onAlreadySubmitted(jobId));
}
