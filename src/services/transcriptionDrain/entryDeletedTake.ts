/**
 * A take the server refused because its entry was deleted (GOO-1040).
 *
 * The take was admitted once, its answer never reached this phone, and the entry was then deleted
 * (here or on another device). entry_deleted proves no entry row references it and that no retry
 * will ever admit it, so keeping the take would keep a recording the user was told was removed, and
 * every Retry would upload it again only to be refused. The upload itself is already gone
 * (shouldDiscardUploadedAudio). This removes the WAV and the job record, as a thin take's purge does.
 */
import * as Sentry from '@sentry/react-native';
import {
  DELETE_ENTRY_COPY_REVIEWED,
  entryDeletedTakeMessage,
} from '../../components/journal/deleteEntryCopy';
import { normalizeRecordingError } from '../recordingUtils';
import { deleteWav, persistRemoveJob } from '../transcriptionPersistence';
import { queueRuntime } from '../transcriptionQueueRuntime';
import { fail as failJob, type TranscriptionJob } from '../transcriptionQueue';
import { drainStepForOwnership } from './ownership';
import { isQueued } from '../transcriptionDiscard';
import { notifyFailed, notifyPending } from './notifications';
import type { DrainIteration } from './types';

/** Removes the take's WAV and record, then shows the entry-deleted line. True when both went. */
async function clearTake(job: TranscriptionJob, e: unknown): Promise<boolean> {
  const wavGone = await deleteWav(job.wavUri);
  const recordGone = wavGone ? await persistRemoveJob(job.jobId) : false;
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'removing a take whose entry was deleted',
    data: { jobId: job.jobId, wavGone, recordGone },
  });
  const cleared = wavGone && recordGone;
  if (queueRuntime.discardsInFlight.has(job.jobId)) return cleared;
  // While the copy is unreviewed the card keeps the line it showed before GOO-1040.
  const line =
    entryDeletedTakeMessage(cleared, DELETE_ENTRY_COPY_REVIEWED) ?? normalizeRecordingError(e, 'Transcription failed');
  // The card is upserted first: a uid change while the take was being cleared removes every card,
  // and the resume leaves a take being settled without one (GOO-1051), so a bare fail would flip
  // nothing. The take's current owner gets it back, with this line or with Retry and Discard over
  // the take it kept; a card already there keeps its place.
  notifyPending(job);
  notifyFailed(job.jobId, line, job.uid);
  return cleared;
}

/** The refusal a Retry of such a take would meet; its words stand while the copy is unreviewed. */
const ENTRY_DELETED_REFUSAL = 'entry_deleted';

export async function removeDeletedEntryTake(job: TranscriptionJob, e: unknown): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  await clearTake(job, e);
  return 'continue';
}

/**
 * A take held as 'entry_deleting' whose entry this phone has just confirmed deleted (GOO-1040).
 * entryDeleteTakeLink linked it to that entry by the key the server refused it on, so a Retry now
 * would be refused as entry_deleted and land here through removeDeletedEntryTake. This gives it
 * that outcome at once: its WAV and record go, and its card shows the entry-deleted line. Its
 * upload, if any, was the entry's recording, which the delete removed.
 *
 * Only a take on its failed card: one a Retry queued, or a discard is removing, is left to that
 * path. True when nothing of it is left on this phone (a take already gone counts).
 *
 * The take is gated from the first synchronous line until the settle ends (GOO-1051): a Retry or a
 * merge resume in that window used to queue it again between the WAV's delete and the record's,
 * and the worker then met a missing WAV and replaced the card's line. A second settle of the same
 * take joins the one running.
 */
export function settleTakeOfDeletedEntry(jobId: string): Promise<boolean> {
  const running = queueRuntime.settlesInFlight.get(jobId);
  if (running) return running;
  const job = queueRuntime.persistedJobs.find((candidate) => candidate.jobId === jobId);
  if (!job) return Promise.resolve(true);
  if (isQueued(queueRuntime.queueState, jobId) || queueRuntime.discardsInFlight.has(jobId)) return Promise.resolve(false);
  const run = clearTake(job, new Error(ENTRY_DELETED_REFUSAL)).finally(() => {
    const next = new Map(queueRuntime.settlesInFlight);
    next.delete(jobId);
    queueRuntime.settlesInFlight = next;
  });
  queueRuntime.settlesInFlight = new Map(queueRuntime.settlesInFlight).set(jobId, run);
  return run;
}
