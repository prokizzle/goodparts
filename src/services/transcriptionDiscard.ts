import type { QueueState, TranscriptionJob } from './transcriptionQueue';

/**
 * How far a discard got. `audio-kept`: the WAV delete failed, so nothing changed and the take is
 * whole. `record-kept`: the WAV is gone but the durable record could not be dropped.
 */
export type DiscardOutcome = 'discarded' | 'audio-kept' | 'record-kept';

/** Whether the runtime queue holds this job, waiting or active (the active job stays at the head). */
export function isQueued(state: QueueState, jobId: string): boolean {
  return state.queue.some((job) => job.jobId === jobId);
}

/** A discard stopped a queued take and then deleted nothing: the take is whole and retryable. */
export const DISCARD_STOPPED_MESSAGE = 'Transcription was stopped. Retry, or discard this recording again.';
/**
 * The WAV is gone but the take's queue record is not. "Still here" would be false, and so would
 * an offer to Retry, which would find the record and fail on the missing file.
 */
export const DISCARD_UNFINISHED_MESSAGE =
  'The audio was deleted, but this take couldn’t be cleared. Tap Discard again.';

/**
 * The failed-card reason a discard that did not land puts back on the take, or null to leave
 * the card alone.
 *
 * A queued take's card reads "transcribing" or "waiting for a connection", and neither offers
 * Retry or Discard. The discard takes the job out of the runtime queue, and the worker lets go of
 * a job it sees being discarded without reporting on it, so after a failed discard nothing would
 * move that card again. A take that was not queued is already on its failed card, whose reason
 * text is worth keeping. The reason depends on how far the discard got: only a take whose WAV
 * survived can still be retried.
 */
export function discardRestoredCardMessage(outcome: DiscardOutcome, wasQueued: boolean): string | null {
  if (!wasQueued || outcome === 'discarded') return null;
  return outcome === 'record-kept' ? DISCARD_UNFINISHED_MESSAGE : DISCARD_STOPPED_MESSAGE;
}

/**
 * What a Retry did. `missing`: no durable record, so no retry can ever succeed. `discarding`: a
 * confirmed discard holds the take, and it settles the card either way.
 */
export type RetryOutcome = 'retrying' | 'missing' | 'discarding';

export type RetryPlan =
  | { outcome: 'retrying'; job: TranscriptionJob }
  | { outcome: 'missing' }
  | { outcome: 'discarding' };

/**
 * Decide a Retry against the durable set and the discards in flight. recording.ts asks twice:
 * before the retry awaits its budget reset, and again after, because a discard confirmed during
 * that write would otherwise find its take re-enqueued and transcribed while it deletes the WAV.
 *
 * A running discard wins over the record's presence either way. Its record is still there until
 * the WAV is gone, and once the record is dropped the answer must still not be `missing`, because
 * the caller clears the card on a miss and the discard may yet fail and need that card.
 */
export function planRetry(
  jobId: string,
  persisted: readonly TranscriptionJob[],
  discarding: Pick<ReadonlySet<string>, 'has'>,
): RetryPlan {
  if (discarding.has(jobId)) return { outcome: 'discarding' };
  const job = persisted.find((j) => j.jobId === jobId);
  return job ? { outcome: 'retrying', job } : { outcome: 'missing' };
}

/** The I/O a discard needs, each step resolving false when it did not land. */
export interface DiscardJobDeps {
  /**
   * Resolves once the transcription worker no longer holds this job, or at once when it never
   * did. The worker checks for a discard before each irreversible step and lets go there.
   */
  workerReleased: (jobId: string) => Promise<void>;
  /** Delete the WAV at this URI. */
  deleteWav: (wavUri: string) => Promise<boolean>;
  /** Drop this job's record from the durable queue. */
  removeRecord: (jobId: string) => Promise<boolean>;
  /** The WAV path for a job with no durable record to read it from. */
  wavPathForJob: (jobId: string) => string;
}

/**
 * Wait for the worker to let go of the take, then discard its WAV, then its durable record.
 *
 * The wait comes first because a Retry can hand the take to the worker before a discard confirmed
 * on the same card runs. Deleting under it let the worker keep transcribing and submit the take
 * the user had just discarded. Nothing is deleted during the wait, so a kill then leaves the take
 * whole, the same as a kill before the WAV delete.
 *
 * WAV first, because the pending card's Retry needs the record, and a record-first discard
 * whose WAV delete failed left a card with no record behind it. Retry then took the
 * missing-record branch and removed the card, while the WAV sat on disk. Stopping at a failed
 * WAV delete leaves the take whole, so Retry and Discard both still work.
 *
 * The other partial state is a record whose WAV is gone. A second Discard finishes it, because
 * deleting an absent WAV succeeds, and the next launch purges the record when it hydrates. It is
 * reported apart from `audio-kept` so the card does not claim the recording is still there.
 */
export async function discardJobArtifacts(
  jobId: string,
  persisted: readonly TranscriptionJob[],
  deps: DiscardJobDeps,
): Promise<DiscardOutcome> {
  const job = persisted.find((j) => j.jobId === jobId);
  await deps.workerReleased(jobId);
  if (!(await deps.deleteWav(job ? job.wavUri : deps.wavPathForJob(jobId)))) return 'audio-kept';
  return (await deps.removeRecord(jobId)) ? 'discarded' : 'record-kept';
}
