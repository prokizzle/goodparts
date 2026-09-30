/**
 * Pure recovery and cleanup rules for the durable transcription queue.
 *
 * Kept beside, but separate from, the runtime FIFO reducer: these decisions run
 * only while reconstructing the queue after launch and must fail closed before
 * deleting any recording. The I/O boundary lives in recordingTranscriptionStartup.ts.
 */

import type { QueueState, TranscriptionJob } from './transcriptionQueue';

/**
 * Startup rebuild. Partition persisted jobs by whether their WAV still exists.
 */
export function hydrate(
  persisted: TranscriptionJob[],
  existingWavJobIds: string[],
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
 * Re-derive every job's `wavUri` from its jobId, discarding a persisted
 * container path that can become stale after an app reinstall (GOO-353).
 * Returns the original array when every path is already current.
 */
export function withCurrentWavPaths(
  jobs: TranscriptionJob[],
  wavPathForJob: (jobId: string) => string,
): TranscriptionJob[] {
  if (jobs.every((job) => job.wavUri === wavPathForJob(job.jobId))) return jobs;
  return jobs.map((job) => ({ ...job, wavUri: wavPathForJob(job.jobId) }));
}

/** Return WAV jobIds that have no durable queue record. */
export function orphanWavJobIds(
  allWavJobIds: string[],
  persistedJobIds: string[],
): string[] {
  const persisted = new Set(persistedJobIds);
  return allWavJobIds.filter((jobId) => !persisted.has(jobId));
}

/** A failed read is never evidence that a WAV is safe to delete. */
export function shouldDeleteOrphanWavs(
  persistedJobsUnreadable: boolean,
  wavListingUnreadable: boolean,
): boolean {
  return !persistedJobsUnreadable && !wavListingUnreadable;
}

/** A failed directory listing is never evidence that a persisted job lost its WAV. */
export function shouldPurgeJobsMissingWav(wavListingUnreadable: boolean): boolean {
  return !wavListingUnreadable;
}

/** Use the durable ids when a failed listing made hydration's survivor set incomplete. */
export function survivorJobIdsForOrphanCleanup(
  hydratedSurvivorIds: readonly string[],
  persistedJobIds: readonly string[],
  wavListingUnreadable: boolean,
): string[] {
  return wavListingUnreadable ? [...persistedJobIds] : [...hydratedSurvivorIds];
}

/** Whether the pending-take count has all of the evidence it needs to be safe. */
export function pendingTakesKnowable(
  persistedJobsUnreadable: boolean,
  wavListingUnreadable: boolean,
  mergedOwnersUnreadable: boolean,
): boolean {
  return !persistedJobsUnreadable && !wavListingUnreadable && !mergedOwnersUnreadable;
}

/** Decide whether startup may replace the durable set with hydrated survivors. */
export function planStartupPersistedRewrite(
  wavListingUnreadable: boolean,
  persistedCount: number,
  survivorCount: number,
): 'rewrite' | 'skip' {
  if (!shouldPurgeJobsMissingWav(wavListingUnreadable)) return 'skip';
  if (survivorCount === persistedCount) return 'skip';
  return 'rewrite';
}

/** Return only the on-disk WAVs that startup can prove are orphaned. */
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

/** Return null, rather than a misleading zero, when startup evidence is incomplete. */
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
