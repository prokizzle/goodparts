import * as Sentry from '@sentry/react-native';
import type { ReflectSubjectRef } from '../../data/reflectSubject';
import type { UnsentLetterAddressee } from '../unsentLetterAddressee';
import { queueRuntime } from '../transcriptionQueueRuntime';
import type { TranscriptionJob } from '../transcriptionQueue';
import { TRANSCRIPTION_HANDLER_UNCONFIGURED } from '../audioCleanupPolicy';
import { activeUid, cardBelongsToActiveSession } from './activeUid';

/** The fields of a job its pending card shows. */
export type PendingNotice = Pick<TranscriptionJob, 'jobId' | 'durationSec' | 'promptId' | 'createdAt' | 'uid' | 'subject'>;

export function notifyPending(
  job: PendingNotice,
  status: 'transcribing' | 'consent' | 'stranded' = 'transcribing',
): void {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(job.uid)) return;
  try {
    cb.onPending(job.jobId, job.durationSec, job.promptId, job.createdAt, status, job.subject ?? null);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onPending' } });
  }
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
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onFailed(jobId, error);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onFailed' } });
  }
}

export function notifyOffline(jobId: string, ownerUid: TranscriptionJob['uid']): void {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onOffline(jobId);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onOffline' } });
  }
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
): Promise<void> {
  const cb = queueRuntime.transcriptionCallbacks;
  // No callback ⇒ nothing can save this yet. Reject so the worker retains the
  // WAV + persisted meta and the job auto-retries on the next launch (once a
  // callback is wired), rather than being silently dropped.
  if (!cb) throw new Error('Transcription handler not configured');
  await cb.onTranscribed(text, durationSec, promptId, jobId, clientKey, subject, ownerUid, addressee);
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
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    await cb.onAlreadySubmitted(jobId);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onAlreadySubmitted' } });
  }
}
