/**
 * One-time transcription queue rebuild on launch and the session-dependent resume
 * that follows once auth has a uid.
 *
 * Split from recording.ts so the live mic session module stays focused on capture
 * lifecycle while startup/resume keep the same impure edges (AsyncStorage, WAV
 * listing, drain kick) the queue already uses elsewhere.
 */

import * as Sentry from '@sentry/react-native';
import { enqueue, resumeCandidates, resumeCardCandidates, strandedCardCandidates } from './transcriptionQueue';
import {
  hydrate,
  planOrphanWavDeletions,
  planStartupPersistedRewrite,
} from './transcriptionQueueStartup';
import { loadMergedOwners, restampAndAdoptOnPersistChain } from './recordingMergedOwners';
import { queueRuntime } from './transcriptionQueueRuntime';
import {
  deleteWav,
  listRecordingWavJobIds,
  readPersistedJobs,
  writePersistedJobs,
} from './transcriptionPersistence';
import { activeUid, drainTranscriptions, notifyPending, notifyStranded } from './transcriptionDrain';
import { wavPathForJob } from './recordingPaths';

/**
 * Do the session-dependent half of startup, and re-do it whenever the session changes.
 *
 * Split out of {@link runStartupSweep} because that runs on app mount, before auth has
 * resolved a uid, and three of its steps only make sense once one exists:
 *
 *  - **Ownership adoption** for jobs persisted before the `uid` field. With no uid there
 *    is nobody to adopt them to, and the sweep is memoized, so doing it there would
 *    strand every legacy take permanently.
 *  - **Pending cards.** A card replayed before attribution could show the next user a
 *    previous user's take, on a card the drain then never resolves.
 *  - **The drain**, which declines everything while the uid is unknown.
 *
 * Idempotent and safe to call repeatedly: `enqueue` is keyed by jobId, `notifyPending`
 * upserts its card, and the drain is single-flight. Called after the sweep and again on
 * every uid change (see RecordingProvider), which is what lets a parked take resume when
 * its account signs back in.
 */
export async function resumeTranscriptionForSession(): Promise<void> {
  const uid = activeUid();
  if (!uid) return;

  try {
    await ensureTranscriptionStartup();
    // Re-checked after every await below, not just once at the top. Startup and the adoption
    // write can both outlast an account switch, and `notifyPending` puts a card straight into
    // the journal store — so a replay that resumed for the previous account would repopulate
    // the list the store's auth subscription has just cleared, visible under the new account
    // (GOO-556). The resume RecordingProvider starts for the account now active replays that
    // account's jobs instead.
    if (activeUid() !== uid) return;

    // Re-stamp the takes of merged accounts (GOO-526) and adopt jobs written before `uid`
    // existed. On the persist chain, so a write landing meanwhile is not overwritten by this
    // snapshot; it writes nothing when nothing changed, so a normal launch performs no write.
    await restampAndAdoptOnPersistChain(uid);
    if (activeUid() !== uid) return;

    // Only this session's takes re-enter the runtime queue and get a card. A foreign job
    // stays in `queueRuntime.persistedJobs` — recoverable if that account returns, or once a proven merge
    // re-owns it — but is invisible and inert here. A take being discarded stays out of both.
    //
    // The take the worker holds is the one difference between the two: it keeps its card, because
    // the user is watching it transcribe and the provider clears every card on the uid change a
    // merge causes, but it is not queued a second time behind the worker. See resumeCandidates.
    const heldJobId = queueRuntime.workerJob?.jobId ?? null;
    for (const job of resumeCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight, heldJobId)) {
      queueRuntime.queueState = enqueue(queueRuntime.queueState, job);
    }
    for (const job of resumeCardCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight)) {
      notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
    }
    for (const job of strandedCardCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight)) {
      notifyStranded(job.jobId, job.createdAt);
    }

    void drainTranscriptions();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'resumeTranscriptionForSession' } });
  }
}

/** Runs the startup sweep at most once (memoized). */
export function ensureTranscriptionStartup(): Promise<void> {
  if (!queueRuntime.startupPromise) queueRuntime.startupPromise = runStartupSweep();
  return queueRuntime.startupPromise;
}

/**
 * Startup rebuild + self-clean (runs once, after a callback is registered):
 *  1. read the persisted durable set,
 *  2. seed the jobId counter past every surviving id (collision-safety),
 *  3. hydrate the queue from persisted jobs whose WAV still exists; purge the
 *     rest from persistence,
 *  4. replay a pending card for each survivor so the feed repopulates,
 *  5. sweep orphaned `recording-*.wav` (on disk but not persisted) to stop
 *     killed/failed jobs leaking WAV files,
 *  6. kick the worker to auto-retry survivors.
 */
async function runStartupSweep(): Promise<void> {
  try {
    queueRuntime.persistedJobs = await readPersistedJobs();
    queueRuntime.persistedJobsLoaded = true;
    // Before the resume below, so a take whose re-stamp never reached the durable set is re-owned
    // from the stored list on this launch (GOO-526).
    await loadMergedOwners();
    queueRuntime.transcriptionSeq = queueRuntime.persistedJobs.reduce(
      (max, j) => Math.max(max, Number(j.jobId) || 0),
      0,
    );

    const existingWavJobIds = await listRecordingWavJobIds();
    const { state } = hydrate(queueRuntime.persistedJobs, existingWavJobIds);
    // Deliberately does NOT populate `queueRuntime.queueState`. resumeTranscriptionForSession() does
    // that, from the ADOPTED queueRuntime.persistedJobs, and it must be the only writer here: `enqueue`
    // is idempotent by jobId, so a pre-adoption copy placed in the queue now would WIN
    // over the adopted one later. The stale copy still carries no uid, isDrainableBy
    // rejects it, and the drain parks it — defeating adoption entirely and stranding the
    // legacy take this migration exists to rescue.
    //
    // `state.queue` is still used below, for the persistence purge and the orphan-WAV
    // survivor set. Both are uid-independent and neither needs the runtime queue.
    // Purge persisted jobs whose WAV is gone (dropped survivors).
    if (planStartupPersistedRewrite(queueRuntime.wavListingUnreadable, queueRuntime.persistedJobs.length, state.queue.length) === 'rewrite') {
      const before = queueRuntime.persistedJobs;
      queueRuntime.persistedJobs = state.queue;
      if (!(await writePersistedJobs(queueRuntime.persistedJobs))) queueRuntime.persistedJobs = before;
    }

    // Pending cards and the drain are BOTH session-dependent, so neither happens here:
    // this runs on mount, before auth has resolved a uid. Replaying a card for a job we
    // cannot yet attribute would show the next user a previous user's take (its duration,
    // prompt and timestamp) on a card that then never resolves, because the drain would
    // decline the job. resumeTranscriptionForSession() does both once a uid exists.

    for (const orphanId of planOrphanWavDeletions(
      existingWavJobIds,
      state.queue.map((j) => j.jobId),
      queueRuntime.persistedJobs.map((j) => j.jobId),
      queueRuntime.persistedJobsUnreadable,
      queueRuntime.wavListingUnreadable,
    )) {
      await deleteWav(wavPathForJob(orphanId));
    }

    // Orphan cleanup above is uid-independent (a WAV with no persisted job belongs to
    // nobody), so it stays here. Everything session-dependent is deferred.
    void resumeTranscriptionForSession();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'transcriptionStartup' } });
  }
}
