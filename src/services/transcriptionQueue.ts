/**
 * Pure state machine for the background transcription queue.
 *
 * Transcription runs off the recording lifecycle: on stop the recorder writes a
 * jobId-scoped WAV to disk and enqueues a {@link TranscriptionJob}. A
 * single-flight worker drains the queue, feeding whisper's one context serially
 * (two entries never transcribe at once). This module is the FIFO + single-flight
 * brain: it holds NO I/O, does NO wall-clock reads (`Date.now`) or `Math.random`,
 * and every export returns NEW state rather than mutating its input — so it can be
 * unit-tested to 100% and reasoned about deterministically. All the impure edges
 * (writing/deleting WAVs, AsyncStorage persistence, invoking `ctx.transcribe`)
 * live in `recording.ts`, which is coverage-excluded.
 */

import type { ReflectSubjectRef } from '../data/reflectSubject';
import { ownerAfterMerge, type MergedTakeOwner } from './mergedTakeOwners';

export interface TranscriptionJob {
  /**
   * Stringified monotonic counter (see recording.ts `nextJobId`). Single scoping
   * key for the WAV filename, {@link QueueState.activeId}, the pending-card key,
   * and the persistence record.
   */
  jobId: string;
  /**
   * Absolute file URI: `${whisperCacheDir()}/recording-${jobId}.wav`.
   *
   * Derived, not authoritative. The container segment of that path changes when
   * the app is reinstalled, so the persisted value is refreshed by
   * {@link withCurrentWavPaths} the moment the durable set is read — never trust
   * a `wavUri` that came straight off disk.
   */
  wavUri: string;
  /** Captured (tracked) duration in seconds at stop. */
  durationSec: number;
  /** Prompt attribution captured at recording START, carried on the job. */
  promptId: string | null;
  /**
   * What this take was a reflection ON, captured at recording START alongside
   * {@link promptId} and carried the same way (GOO-375).
   *
   * Travels on the job rather than being read at drain time for the same reason
   * `promptId` does: the modal that knew the subject may have closed, and the drain
   * can run in a later session entirely.
   *
   * Optional, and absent on every job persisted before this field existed — those
   * read as "no subject", which is exactly right: they were free takes or prompt
   * answers. Never assume the key is present.
   */
  subject?: ReflectSubjectRef | null;
  /**
   * Epoch ms stamped ONCE by recording.ts's synchronous stop path (the impure
   * boundary). The reducers only carry it — never generate it — so the persisted
   * job, the pending card, and the feed ordering all share one `createdAt` that
   * is stable across a kill + rehydrate.
   */
  createdAt: number;
  /**
   * Set once the irreversible submit RPC succeeds, before queue cleanup. Lets a
   * kill or a spurious submit-timeout retry finish handoff without re-submitting.
   */
  submittedEntryId?: string;
  /**
   * How many times the drain has failed this take with a NETWORK-shaped error.
   *
   * Persisted so the budget survives a kill: without it a relaunch would restart
   * the count and a take could retry forever across sessions. Absent on jobs
   * written before this existed, which reads as zero — the correct start.
   *
   * Only network failures increment it. A terminal failure fails the take
   * immediately, so it never gets this far.
   */
  networkAttempts?: number;
  /**
   * The Supabase/Firebase uid of the session that recorded this take.
   *
   * The queue is a single AsyncStorage record shared by every session on the device, so
   * without an owner a take recorded before a sign-out would be drained and admitted
   * under whatever uid happens to be current when the worker next runs — leaking one
   * user's audio into another account on a shared device.
   *
   * Optional because jobs persisted by builds before this field exists have no owner.
   * {@link adoptOwnerlessJobs} assigns those on the next hydrate rather than stranding
   * them; see its doc for why that is the safe direction.
   *
   * The one other write after stamping: when a merge claim is proven to have moved this
   * anonymous account's journal into a permanent account, {@link restampMergedJobs} re-owns
   * the take to that account (GOO-526). Only that exact source moves, and a submit still
   * names this persisted owner, never one resolved through the merged-owner list.
   */
  uid?: string | null;
  /**
   * The anonymous account this take was recorded under, set only when {@link restampMergedJobs}
   * re-owned it after a proven merge (GOO-526). Absent on every other take.
   *
   * Records proven merge provenance for cloud consent (GOO-654) and recovery of folded
   * reflection subjects (GOO-593). Consent belongs to the account that gave it, and
   * the anonymous account's grant covers the takes it recorded, so a re-owned take may go to the
   * cloud on it without granting the destination account anything for its own takes. Never an
   * owner: ownership checks and every submit use `uid`.
   */
  mergedFrom?: string;
  // (predicate for this field lives at the bottom of the file: isAlreadySubmitted)
}

export interface QueueState {
  /** FIFO of jobs. The active job (if any) REMAINS at index 0 while running. */
  queue: TranscriptionJob[];
  /** jobId of the in-flight job, or null when idle (single-flight gate). */
  activeId: string | null;
}

/** Empty queue, nothing running. */
export function initialQueueState(): QueueState {
  return { queue: [], activeId: null };
}

/**
 * Append `job` to the queue (FIFO). Idempotent by jobId: if a job with the same
 * jobId is already queued, the state is returned unchanged (no duplicate ids).
 * Never sets `activeId` — enqueue never starts work; the worker's `startNext`
 * does.
 */
export function enqueue(state: QueueState, job: TranscriptionJob): QueueState {
  if (state.queue.some((existing) => existing.jobId === job.jobId)) {
    return state;
  }
  return { ...state, queue: [...state.queue, job] };
}

/**
 * Single-flight gate. Returns the job the worker should transcribe next, or
 * null when it must not start one:
 *  - `activeId` already set  → something is running → { state, job: null }.
 *  - queue empty             → nothing to do        → { state, job: null }.
 * Otherwise pick the head, mark it active (it stays at queue[0] while running),
 * and return it.
 */
export function startNext(state: QueueState): {
  state: QueueState;
  job: TranscriptionJob | null;
} {
  if (state.activeId !== null) return { state, job: null };
  if (state.queue.length === 0) return { state, job: null };
  const head = state.queue[0];
  return { state: { ...state, activeId: head.jobId }, job: head };
}

/** Remove one job from the runtime queue and release its single-flight slot. */
function removeRuntimeJob(state: QueueState, jobId: string): QueueState {
  return {
    queue: state.queue.filter((job) => job.jobId !== jobId),
    activeId: state.activeId === jobId ? null : state.activeId,
  };
}

/**
 * Success path. Remove the job with `jobId` from the queue and, if it was the
 * active one, clear `activeId` so the worker can start the next job. The caller
 * deletes the WAV + drops the job from persistence.
 */
export function complete(state: QueueState, jobId: string): QueueState {
  return removeRuntimeJob(state, jobId);
}

/**
 * Failure path. Structurally identical to {@link complete} (remove from queue +
 * clear a matching `activeId`), but kept a DISTINCT export to document that the
 * caller RETAINS the WAV + persisted meta for Retry / relaunch. Separated so the
 * worker's success vs failure branches read clearly and each is independently
 * unit-testable.
 */
export function fail(state: QueueState, jobId: string): QueueState {
  return removeRuntimeJob(state, jobId);
}

/**
 * Offline deferral. Clear a matching `activeId` (so the single-flight worker can
 * stop cleanly) but KEEP the job in the queue — unlike {@link fail}, the job stays
 * at the head of the runtime queue so a re-drain on reconnect picks it up again.
 * Used when a cloud upload can't proceed because the device is offline: the take is
 * neither lost nor failed, just waiting for connectivity.
 */
export function defer(state: QueueState, jobId: string): QueueState {
  return {
    queue: state.queue,
    activeId: state.activeId === jobId ? null : state.activeId,
  };
}

/**
 * Startup rebuild. Partition the persisted jobs by whether their WAV still
 * exists on disk:
 *  - survivors (WAV present) → the rebuilt {@link QueueState} (nothing active),
 *  - the rest               → `dropped` (WAV gone; caller purges from persistence).
 *
 * Expects `persisted` to have been through {@link withCurrentWavPaths} already —
 * recording.ts normalizes at the single point where the durable set is read, so
 * every consumer (this, Retry, Discard, the drain) sees current paths.
 */
export function hydrate(
  persisted: TranscriptionJob[],
  existingWavJobIds: string[]
): { state: QueueState; dropped: TranscriptionJob[] } {
  const present = new Set(existingWavJobIds);
  const survivors: TranscriptionJob[] = [];
  const dropped: TranscriptionJob[] = [];
  for (const job of persisted) {
    if (present.has(job.jobId)) survivors.push(job);
    else dropped.push(job);
  }
  return { state: { queue: survivors, activeId: null }, dropped };
}

/**
 * Re-derive every job's `wavUri` from its jobId, discarding whatever absolute
 * path was persisted.
 *
 * `wavUri` is stored as an absolute path into the app's Documents container, and
 * iOS changes that container's UUID on reinstall. A take that outlives an install
 * then carries a path that no longer resolves — while the file itself sits at the
 * current path under the same deterministic name, because `wavPathForJob` is a
 * pure function of the jobId. The persisted absolute path therefore buys nothing
 * and costs a stranded take.
 *
 * That is GOO-353. `recording-1.wav` was still on disk, so the job survived
 * {@link hydrate}, and the drain then read the OLD container's path: "File ... is
 * not readable" (GOODPARTS-IOS-14), with cleanup failing the same way twenty
 * seconds later (GOODPARTS-IOS-15). Retry could never succeed, because Retry
 * re-reads the same persisted path. Applying this at the read boundary is what
 * makes Retry work at all.
 *
 * Returns the SAME array reference when every path already matches, so the
 * common case doesn't churn a fresh array on every read.
 */
export function withCurrentWavPaths(
  jobs: TranscriptionJob[],
  wavPathForJob: (jobId: string) => string
): TranscriptionJob[] {
  if (jobs.every((job) => job.wavUri === wavPathForJob(job.jobId))) return jobs;
  return jobs.map((job) => ({ ...job, wavUri: wavPathForJob(job.jobId) }));
}

/**
 * Startup sweep. Return the jobIds whose WAV is present on disk but NOT in the
 * persisted set — leftover `recording-*.wav` from killed/failed jobs that the
 * caller must delete to avoid file leaks.
 */
export function orphanWavJobIds(
  allWavJobIds: string[],
  persistedJobIds: string[]
): string[] {
  const persisted = new Set(persistedJobIds);
  return allWavJobIds.filter((jobId) => !persisted.has(jobId));
}

/**
 * Whether startup may delete on-disk WAVs with no matching persisted job.
 * When the durable queue could not be read, or the WAV directory could not be
 * listed, the survivor set is unknowable — deleting orphans would treat every
 * WAV as unreferenced and destroy recordings.
 */
export function shouldDeleteOrphanWavs(
  persistedJobsUnreadable: boolean,
  wavListingUnreadable: boolean,
): boolean {
  return !persistedJobsUnreadable && !wavListingUnreadable;
}

/**
 * Whether startup may drop persisted jobs whose WAV was not seen on disk.
 * An empty listing from a failed directory read is indistinguishable from
 * "no WAVs exist" — purging on that signal drops the durable queue itself.
 */
export function shouldPurgeJobsMissingWav(wavListingUnreadable: boolean): boolean {
  return !wavListingUnreadable;
}

/**
 * JobIds treated as referenced when deciding which on-disk WAVs are orphans.
 * When listing failed, fall back to the persisted set rather than the hydrated
 * survivor list (which would be empty if hydrate ran against a failed listing).
 */
export function survivorJobIdsForOrphanCleanup(
  hydratedSurvivorIds: readonly string[],
  persistedJobIds: readonly string[],
  wavListingUnreadable: boolean,
): string[] {
  return wavListingUnreadable ? [...persistedJobIds] : [...hydratedSurvivorIds];
}

/**
 * Whether {@link pendingTakeCount} can answer confidently (not fail-closed to null).
 *
 * The merged-owner list is evidence too, not just the two startup reads. The count filters the
 * durable set by owner and resolves each take through that list, so a list that could not be read
 * is held EMPTY in memory while the queue itself reads fine — and a take a proven merge already
 * moved into the account signing in then looks like another account's and drops out of the count.
 * "No merges happened" and "we could not find out" are the same empty list; only one of them is
 * safe to answer 0 from.
 */
export function pendingTakesKnowable(
  persistedJobsUnreadable: boolean,
  wavListingUnreadable: boolean,
  mergedOwnersUnreadable: boolean,
): boolean {
  return !persistedJobsUnreadable && !wavListingUnreadable && !mergedOwnersUnreadable;
}

/**
 * Startup persistence rewrite plan. When listing succeeded and hydrate dropped jobs
 * whose WAV is gone, the durable set should shrink to survivors only. Returns null when
 * no rewrite should be attempted (listing failed, or counts already match).
 */
export function planStartupPersistedRewrite(
  wavListingUnreadable: boolean,
  persistedCount: number,
  survivorCount: number,
): 'rewrite' | 'skip' {
  if (!shouldPurgeJobsMissingWav(wavListingUnreadable)) return 'skip';
  if (survivorCount === persistedCount) return 'skip';
  return 'rewrite';
}

/**
 * Orphan WAV jobIds safe to delete on startup. Empty when either the durable queue or
 * the WAV directory could not be read — the exact fail-closed contract runStartupSweep
 * must honor before calling deleteWav.
 */
export function planOrphanWavDeletions(
  allWavJobIds: readonly string[],
  hydratedSurvivorIds: readonly string[],
  persistedJobIds: readonly string[],
  persistedJobsUnreadable: boolean,
  wavListingUnreadable: boolean,
): string[] {
  if (!shouldDeleteOrphanWavs(persistedJobsUnreadable, wavListingUnreadable)) return [];
  const survivorIds = survivorJobIdsForOrphanCleanup(
    hydratedSurvivorIds,
    persistedJobIds,
    wavListingUnreadable,
  );
  return orphanWavJobIds([...allWavJobIds], survivorIds);
}

/**
 * Pending-take count for auth gating. Returns null (unknown) when any of the reads the count
 * rests on failed — never 0, which would let account linking proceed while takes may exist.
 */
export function resolvedPendingTakeCount(
  persistedJobCount: number,
  persistedJobsUnreadable: boolean,
  wavListingUnreadable: boolean,
  mergedOwnersUnreadable: boolean,
): number | null {
  if (!pendingTakesKnowable(persistedJobsUnreadable, wavListingUnreadable, mergedOwnersUnreadable)) {
    return null;
  }
  return persistedJobCount;
}

/**
 * Whether this take's `uid` names an owner at all.
 *
 * A take can be ownerless in three spellings: the field is absent (persisted by a build from
 * before it existed), explicitly null, or an empty string. Every rule that asks the question has
 * to give the same answer, or a take is ownerless to one and foreign to another — which is how
 * the sign-in safety count came to skip the very legacy takes {@link adoptOwnerlessJobs} then
 * adopts into whichever account just signed in (GOO-591).
 */
export function hasTakeOwner(uid: TranscriptionJob['uid']): uid is string {
  return typeof uid === 'string' && uid.length > 0;
}

/**
 * Count only takes this session would strand by switching to another account.
 *
 * With no active account there is no owner to filter by, so every durable job counts: nothing
 * here is provably someone else's, and the conservative answer is all of them.
 *
 * An ownerless take counts in every spelling (see {@link hasTakeOwner}). It is exactly the take
 * {@link adoptOwnerlessJobs} would hand to whichever account signs in next, so letting it drop
 * out of the count would let the sign-in skip the guard and then adopt the recording.
 */
export function pendingTakeCountForOwner(
  jobs: readonly TranscriptionJob[],
  uid: string | null,
  mergedOwners: readonly MergedTakeOwner[],
): number {
  return uid === null
    ? jobs.length
    : jobs.filter((job) => !hasTakeOwner(job.uid) || ownerAfterMerge(job.uid, mergedOwners) === uid)
        .length;
}

/**
 * Runtime queue after enqueue + durable persist. When persistence fails, roll back the
 * in-memory enqueue so the worker never sees a job with no durable record.
 */
export function queueAfterPersistAdd(
  state: QueueState,
  job: TranscriptionJob,
  persisted: boolean,
): QueueState {
  const enqueued = enqueue(state, job);
  return persisted ? enqueued : fail(enqueued, job.jobId);
}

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

/**
 * Deterministic, per-submission Storage object-key suffix for a long cloud
 * take's `entry-audio` upload. recording.ts passes the key straight to
 * `createEntryAudioUploadUrl` (supabase/journal.ts), which is what prefixes
 * `${uid}/` and appends the `.wav` extension to form the final object path.
 *
 * `jobId` ALONE is not safe as the key: it's `transcriptionSeq`, a per-app-
 * session monotonic counter seeded from whatever survives in the persisted
 * queue at startup (see recording.ts `runStartupSweep`). In the common case
 * the queue is empty at startup, so the counter resets to 0 and `nextJobId()`
 * mints "1" again after every relaunch — a brand-new take can collide with an
 * unrelated earlier take's jobId if the worker hasn't drained it yet. Because
 * the upload is `upsert: true`, a collision silently overwrites the earlier
 * take's pending audio in Storage.
 *
 * Mixing in `createdAt` (stamped once by recording.ts's synchronous stop path,
 * carried on the persisted job, never regenerated) makes the key unique per
 * submission while staying IDENTICAL across a retry of the SAME job: a retry
 * re-enqueues the same persisted `TranscriptionJob` (same jobId + same
 * createdAt), so it re-derives the same key and re-upserts the SAME object
 * instead of orphaning the first attempt's.
 */
export function storageObjectKey(job: Pick<TranscriptionJob, 'jobId' | 'createdAt'>): string {
  return `${job.jobId}-${job.createdAt}`;
}

/**
 * Whether a drained job's irreversible work is already done, so the drain must finish
 * the handoff instead of transcribing and submitting again.
 *
 * A predicate rather than the inline truthiness check it replaces, for two reasons.
 * It is the branch that decides whether an entry gets submitted a second time, and
 * `recording.ts` is excluded from `collectCoverageFrom` — so written inline it was the
 * one decision in this feature that nothing could test. And it rejects an empty string
 * explicitly: `submittedEntryId` is persisted to AsyncStorage and read back with no
 * field validation, so `""` is representable, and treating it as "submitted" would
 * strand a take that was never actually saved.
 */
export function isAlreadySubmitted(job: Pick<TranscriptionJob, 'submittedEntryId'>): boolean {
  return typeof job.submittedEntryId === 'string' && job.submittedEntryId.length > 0;
}

/**
 * The reflection subject to submit for a job, normalised to `null` when absent (GOO-375).
 *
 * Exists as a named function rather than `job.subject ?? null` at the two drain sites
 * because the absent case is not hypothetical: jobs persisted before this field existed
 * have no such key, they are read back from AsyncStorage with no field validation, and
 * they must submit as free takes. Inline, that reasoning is a `??` nobody can test —
 * `recording.ts` is coverage-excluded, so this is the only place the branch can be pinned.
 *
 * Also collapses a stored `undefined` and a stored `null` to one value, so callers never
 * have to decide which of the two an old record produced.
 */
export function subjectForJob(job: Pick<TranscriptionJob, 'subject'>): ReflectSubjectRef | null {
  return job.subject ?? null;
}

/** Only a proven merged take may lose an unavailable part/person link (GOO-593). */
export function shouldRecoverMergedSubject(job: TranscriptionJob, error: unknown): boolean {
  if (!hasTakeOwner(job.uid) || typeof job.mergedFrom !== 'string'
    || !job.mergedFrom || job.mergedFrom === job.uid || isAlreadySubmitted(job)) return false;
  if (job.subject?.kind !== 'part' && job.subject?.kind !== 'mention') return false;
  if (typeof error !== 'object' || error === null) return false;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string'
    && /^subject_not_owned(?:_no_entry)?(?: \[code=42501(?: [\s\S]*)?\])?$/.test(message);
}


/**
 * Whether the worker may transcribe and submit this job right now.
 *
 * The leak this closes is structural rather than remedial: a foreign job is never
 * eligible, so nothing has to be deleted to keep it from being admitted under the wrong
 * account. That matters because the alternative — purging the queue on sign-out — destroys
 * takes the app has explicitly told the user it is holding for them (the trial-gate
 * failure path says "subscribe, then tap Retry to save this one"), and it destroys them
 * before the sign-out that justified it is known to have succeeded.
 *
 * A job whose owner is unknown (`undefined`) is NOT drainable here. Ownership is assigned
 * once, at hydrate, by {@link adoptOwnerlessJobs} — keeping this predicate a pure question
 * about a stamped job rather than a place where a missing owner silently becomes the
 * current one.
 *
 * A null `currentUid` (signed out, or before bootstrap) drains nothing: there is no
 * account to admit into.
 */
export function isDrainableBy(
  job: Pick<TranscriptionJob, 'uid'>,
  currentUid: string | null,
): boolean {
  if (!currentUid) return false;
  if (!hasTakeOwner(job.uid)) return false;
  return job.uid === currentUid;
}

/** What the drain should do when a long-running step finishes under a different session. */
export type JobOwnershipAction = 'proceed' | 'park' | 'defer';

/**
 * Re-check job ownership after an await. The drain validates at the head of each iteration,
 * but transcription and upload can take tens of seconds — long enough for sign-out or account
 * switch. Submitting under the wrong account is irreversible; parking keeps the WAV for the
 * owner without surfacing a false error card.
 */
export function jobOwnershipAction(
  jobUid: TranscriptionJob['uid'],
  currentUid: string | null,
): JobOwnershipAction {
  if (!currentUid) return 'defer';
  if (!isDrainableBy({ uid: jobUid }, currentUid)) return 'park';
  return 'proceed';
}

/**
 * One-time ownership migration, applied at hydrate.
 *
 * Jobs persisted by a build without the `uid` field carry no owner, and a predicate that
 * refused them outright would strand every take queued across the upgrade — including the
 * failed ones the app is holding for Retry. Assigning the CURRENT uid is the safe
 * direction: in the overwhelming case no sign-out happened across the upgrade, so the
 * current session is the one that recorded them.
 *
 * The residual is narrow and strictly no worse than the behaviour being replaced: if the
 * user signed out between recording and upgrading, one pre-existing take is adopted by
 * the new account — exactly what the old code did for every take, once, for jobs that
 * predate the field. Every job stamped from here on is scoped correctly.
 *
 * Also used, with the anonymous uid a merge claim is minted from, to stamp ownerless jobs
 * before a sign-in can switch accounts (GOO-526). A take stamped that way moves to the
 * permanent account only through {@link restampMergedJobs}, after a proven merge, and
 * never merely because that account is the one live when the queue is next read.
 *
 * Returns the same array identity when nothing needs adopting, so a hydrate that changes
 * nothing does not trigger a persistence write.
 */
export function adoptOwnerlessJobs(
  jobs: TranscriptionJob[],
  currentUid: string | null,
): TranscriptionJob[] {
  if (!currentUid) return jobs;
  if (!jobs.some((job) => !hasTakeOwner(job.uid))) return jobs;
  return jobs.map((job) => (hasTakeOwner(job.uid) ? job : { ...job, uid: currentUid }));
}

/**
 * Remove a job from the RUNTIME queue while KEEPING its WAV and persisted record.
 *
 * Structurally identical to {@link fail} and {@link complete}, and kept a distinct export
 * for the same reason they are distinct from each other: the caller's obligation differs.
 * A parked job is not failed — it belongs to a different account and must not surface as
 * an error, must not delete its WAV, and must become drainable again if that account
 * signs back in, or if a proven merge re-owns it to the account that is live
 * ({@link restampMergedJobs}). Without this the drain would meet a foreign job at the queue head,
 * decline it, and loop on it forever.
 */
export function park(state: QueueState, jobId: string): QueueState {
  return removeRuntimeJob(state, jobId);
}

/**
 * Apply a partial update to one job in BOTH the runtime queue and the durable
 * snapshot. recording.ts keeps these in lock-step whenever a field must survive
 * a kill (submittedEntryId, networkAttempts); diverging them would make a relaunch
 * read stale persistence while the worker sees fresh runtime state.
 */
export function patchJobInSnapshots(
  queue: QueueState,
  persisted: readonly TranscriptionJob[],
  jobId: string,
  patch: Partial<TranscriptionJob>,
): { queue: QueueState; persisted: TranscriptionJob[] } {
  const apply = (job: TranscriptionJob): TranscriptionJob =>
    job.jobId === jobId ? { ...job, ...patch } : job;
  return {
    persisted: persisted.map(apply),
    queue: {
      ...queue,
      queue: queue.queue.map(apply),
    },
  };
}

/**
 * The runtime queue after a {@link patchJobInSnapshots} whose durable write failed: the patched job
 * goes back to its copy from `before` the patch, and nothing else in `current` changes.
 *
 * recording.ts used to restore the whole queue from before the write, which also undid whatever
 * happened to the queue during it. A discard confirmed then takes its job out, and the restore put
 * the job back, so a later drain processed a take whose WAV and record the discard had deleted. A
 * job no longer in `current` stays out, and one not in `before` was never patched.
 */
export function revertJobPatch(current: QueueState, before: QueueState, jobId: string): QueueState {
  const original = before.queue.find((job) => job.jobId === jobId);
  if (!original) return current;
  return { ...current, queue: current.queue.map((job) => (job.jobId === jobId ? original : job)) };
}

/**
 * Re-own the jobs of every merged source to its destination (GOO-526).
 *
 * Only an exact `job.uid === from` moves, never "the previous uid" or "whatever cannot drain", and
 * only the owner changes, with `mergedFrom` recording the account it moved from (for its consent,
 * GOO-654): the budget, the submitted entry, the subject and the timestamps carry over,
 * so a take that already admitted finishes its handoff instead of submitting again. Ownerless jobs
 * are left to {@link adoptOwnerlessJobs}. Returns the same array when no job moves, so a pass with
 * nothing to do writes nothing, and a second pass is a no-op.
 */
export function restampMergedJobs(
  jobs: TranscriptionJob[],
  owners: readonly MergedTakeOwner[],
): TranscriptionJob[] {
  if (!jobs.some((job) => ownerAfterMerge(job.uid, owners) !== job.uid)) return jobs;
  return jobs.map((job) => {
    if (!hasTakeOwner(job.uid)) return job;
    const uid = ownerAfterMerge(job.uid, owners);
    return uid === job.uid ? job : { ...job, uid, mergedFrom: job.uid };
  });
}

/**
 * {@link restampMergedJobs} applied to the runtime queue and the durable set together, like
 * {@link patchJobInSnapshots}. The runtime queue is patched too because it can hold a job the durable
 * set's resume would never re-enqueue over (enqueue keeps the copy already queued), such as a take
 * deferred offline. `activeId` is untouched. Each snapshot keeps its identity when nothing in it
 * moved, and `changed` says whether either did.
 */
export function restampMergedSnapshots(
  queue: QueueState,
  persisted: TranscriptionJob[],
  owners: readonly MergedTakeOwner[],
): { queue: QueueState; persisted: TranscriptionJob[]; changed: boolean } {
  const nextPersisted = restampMergedJobs(persisted, owners);
  const nextJobs = restampMergedJobs(queue.queue, owners);
  return {
    queue: nextJobs === queue.queue ? queue : { ...queue, queue: nextJobs },
    persisted: nextPersisted,
    changed: nextPersisted !== persisted || nextJobs !== queue.queue,
  };
}

/**
 * The durable jobs a resume for `uid` replays a card for, in their durable order.
 *
 * A job being discarded stays out: its card is about to go, and putting one back would flip it to
 * transcribing over a WAV that is being deleted. Everything else this account owns gets its card,
 * including the job the worker is holding — that one is being worked on right now, and after a
 * proven merge it is this account's take even though the copy the worker holds still names the
 * account it merged from.
 */
export function resumeCardCandidates(
  persisted: readonly TranscriptionJob[],
  uid: string,
  discarding: Pick<ReadonlyMap<string, unknown>, 'has'>,
): TranscriptionJob[] {
  return persisted.filter((job) => isDrainableBy(job, uid) && !discarding.has(job.jobId));
}

/** Foreign takes stay recoverable by their owner, but remain discardable on this device. */
export function strandedCardCandidates(
  persisted: readonly TranscriptionJob[],
  uid: string,
  discarding: Pick<ReadonlyMap<string, unknown>, 'has'>,
): TranscriptionJob[] {
  return persisted.filter((job) => !isDrainableBy(job, uid) && !discarding.has(job.jobId));
}

/**
 * The durable jobs a resume for `uid` puts back in the runtime queue: the ones it replays a card
 * for, minus the job the worker holds, `heldJobId`. Between the worker's `complete` and its durable
 * removal that job is still on disk, and queueing it again would transcribe it twice, or report a
 * take that already saved as failed. It keeps its card; only the second place in the queue goes.
 */
export function resumeCandidates(
  persisted: readonly TranscriptionJob[],
  uid: string,
  discarding: Pick<ReadonlyMap<string, unknown>, 'has'>,
  heldJobId: string | null,
): TranscriptionJob[] {
  return resumeCardCandidates(persisted, uid, discarding).filter(
    (job) => job.jobId !== heldJobId,
  );
}

/**
 * The `consentWaiting` jobIds that are still real, for {@link consentWaitingTakeCount} in
 * recording.ts (GOO-676).
 *
 * `consentWaiting` only ever gains ids (the drain adds one when it parks a take for consent);
 * nothing in that set expires on its own. An id lingers there after the take it named is gone
 * — discarded, completed, or purged as an orphan — and after a session switch its recorded
 * owner is no longer the live account. Raw set size counts both as still-waiting, which is
 * wrong in both directions: a discarded or completed take is not waiting for anything, and a
 * take switched away from is not waiting FOR THIS ACCOUNT (it may not even be rendered in this
 * session — see {@link isDrainableBy}). Filtering against the durable set and the active
 * account on every read, rather than trying to keep `consentWaiting` itself always current, is
 * what makes this correct regardless of which path removed or re-owned the take.
 */
export function liveConsentWaitingIds(
  consentWaiting: ReadonlySet<string>,
  persisted: readonly TranscriptionJob[],
  currentUid: string | null,
): string[] {
  const persistedById = new Map(persisted.map((job) => [job.jobId, job]));
  return [...consentWaiting].filter((jobId) => {
    const job = persistedById.get(jobId);
    return job !== undefined && isDrainableBy(job, currentUid);
  });
}

/**
 * `consentWaiting` with `jobId` removed, if present. Called wherever a job leaves the durable
 * set for good (`persistRemoveJob` in recording.ts) so the set cannot grow without bound over a
 * session that discards or completes many consent-waiting takes — {@link liveConsentWaitingIds}
 * alone keeps the COUNT correct, but leaves the id parked in memory forever otherwise.
 */
export function pruneConsentWaiting(
  consentWaiting: ReadonlySet<string>,
  jobId: string,
): ReadonlySet<string> {
  if (!consentWaiting.has(jobId)) return consentWaiting;
  return new Set([...consentWaiting].filter((id) => id !== jobId));
}
