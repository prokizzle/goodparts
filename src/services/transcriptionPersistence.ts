import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {
  patchJobInSnapshots,
  pruneConsentWaiting,
  revertJobPatch,
  restampMergedJobs,
  shouldRecoverMergedSubject,
  type TranscriptionJob,
} from './transcriptionQueue';
import { withCurrentWavPaths } from './transcriptionQueueStartup';
import {
  TRANSCRIPTION_QUEUE_KEY,
  clearServerGrantRefusals,
  queueRuntime,
} from './transcriptionQueueRuntime';
import { RECORDING_WAV_PREFIX, wavPathForJob, whisperCacheDir } from './recordingPaths';

// The ONE place the durable set enters the process, which is why the WAV paths
// are refreshed here: every later consumer (hydrate, the drain, Retry, Discard)
// reads from `persistedJobs`, so normalizing at this boundary fixes all of them
// at once instead of each remembering to re-derive. See withCurrentWavPaths for
// why a persisted absolute path goes stale (GOO-353).
export async function readPersistedJobs(): Promise<TranscriptionJob[]> {
  try {
    const raw = await AsyncStorage.getItem(TRANSCRIPTION_QUEUE_KEY);
    if (!raw) {
      // No key at all is a genuinely empty queue, not a failed read.
      queueRuntime.persistedJobsUnreadable = false;
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      queueRuntime.persistedJobsUnreadable = true;
      return [];
    }
    queueRuntime.persistedJobsUnreadable = false;
    return withCurrentWavPaths(parsed as TranscriptionJob[], wavPathForJob);
  } catch (e) {
    queueRuntime.persistedJobsUnreadable = true;
    Sentry.captureException(e, { tags: { flow: 'readPersistedQueue' } });
    return [];
  }
}

async function writePersistedJobs(jobs: TranscriptionJob[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(TRANSCRIPTION_QUEUE_KEY, JSON.stringify(jobs));
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'writePersistedQueue' } });
    return false;
  }
}

/** Append to the durable set (idempotent by jobId) and rewrite it. */
export function serializePersist(op: () => Promise<void>): Promise<void> {
  const run = queueRuntime.persistChain.then(op, op); // run regardless of a prior rejection
  queueRuntime.persistChain = run.catch(() => {});
  return run;
}

export async function persistAddJob(job: TranscriptionJob): Promise<boolean> {
  let persisted = true;
  await serializePersist(async () => {
    if (queueRuntime.persistedJobs.some((j) => j.jobId === job.jobId)) return;
    const before = queueRuntime.persistedJobs;
    // Re-stamped when the write runs, not when the caller stamped it: a merge proven in between
    // whose re-stamp ran earlier on this chain would otherwise leave this copy under the anonymous
    // owner (GOO-526).
    queueRuntime.persistedJobs = [...queueRuntime.persistedJobs, ...restampMergedJobs([job], queueRuntime.mergedOwners)];
    persisted = await writePersistedJobs(queueRuntime.persistedJobs);
    if (!persisted) queueRuntime.persistedJobs = before;
  });
  return persisted;
}

/**
 * Drop a jobId from the durable set and rewrite it (success / discard). Resolves false when
 * the write failed and the durable set was restored, so a discard can tell it didn't land.
 */
export async function persistRemoveJob(jobId: string): Promise<boolean> {
  let removed = true;
  await serializePersist(async () => {
    const before = queueRuntime.persistedJobs;
    queueRuntime.persistedJobs = queueRuntime.persistedJobs.filter((j) => j.jobId !== jobId);
    removed = await writePersistedJobs(queueRuntime.persistedJobs);
    if (!removed) queueRuntime.persistedJobs = before;
  });
  if (removed) {
    queueRuntime.consentWaiting = new Set(pruneConsentWaiting(queueRuntime.consentWaiting, jobId));
    clearServerGrantRefusals(jobId);
  }
  return removed;
}

/** Stamp the server entry id onto a queued job immediately after submit succeeds. */
export async function persistMarkSubmitted(jobId: string, entryId: string): Promise<void> {
  return serializePersist(async () => {
    const beforeJobs = queueRuntime.persistedJobs;
    const beforeQueue = queueRuntime.queueState;
    const patched = patchJobInSnapshots(queueRuntime.queueState, queueRuntime.persistedJobs, jobId, {
      submittedEntryId: entryId,
    });
    queueRuntime.persistedJobs = patched.persisted;
    queueRuntime.queueState = patched.queue;
    if (!(await writePersistedJobs(queueRuntime.persistedJobs))) {
      queueRuntime.persistedJobs = beforeJobs;
      // Only this job's patch is undone. The queue can change during the write (a discard takes
      // its job out), and restoring the snapshot from before it would put a discarded take back.
      // persistedJobs is safe to restore whole: its drain-time writers all run in this chain.
      queueRuntime.queueState = revertJobPatch(queueRuntime.queueState, beforeQueue, jobId);
    }
  });
}

/**
 * Record that a network-shaped attempt failed, so the retry budget survives a kill.
 *
 * Mirrors persistMarkSubmitted: the runtime queue and the durable set both carry the
 * job, so both have to be updated or a relaunch would read a stale count.
 */
export async function persistNetworkAttempt(jobId: string, attempts: number): Promise<void> {
  return serializePersist(async () => {
    const beforeJobs = queueRuntime.persistedJobs;
    const patched = patchJobInSnapshots(queueRuntime.queueState, queueRuntime.persistedJobs, jobId, {
      networkAttempts: attempts,
    });
    queueRuntime.persistedJobs = patched.persisted;
    queueRuntime.queueState = patched.queue;
    if (!(await writePersistedJobs(queueRuntime.persistedJobs))) {
      // Roll back the DURABLE copy only, and keep the runtime bump (GOO-586).
      //
      // This is the opposite of persistMarkSubmitted, deliberately. There, reverting is the
      // safe direction: believing a take was submitted when the write did not land risks
      // submitting it twice. Here the safe direction is forward. The budget is what ends a
      // retry loop, and reverting it also reverted the in-memory count, so the drain's
      // `(job.networkAttempts ?? 0) + 1` computed 1 on every pass, shouldRetryTranscription
      // stayed true against MAX_NETWORK_ATTEMPTS, and the take re-armed a five-second timer
      // forever — uploading on every tick, for the life of the process, on a device whose
      // storage was already failing.
      //
      // A budget that survives only in memory is worth more than one that resets: the worst
      // case is a count lost at relaunch, which spends the budget again rather than never
      // spending it at all.
      queueRuntime.persistedJobs = beforeJobs;
    }
  });
}

/**
 * Persist a recovery patch before reflecting it in the runtime queue.
 *
 * A recovery lets Retry save the same take with one rejected attachment removed. The durable copy
 * has to win: applying the patch to the runtime queue first would let a killed app retry with a
 * fallback that never reached disk; restoring a stale runtime snapshot after the write would put a
 * take discarded during it back in the queue. Both recovery paths use this boundary so those rules
 * cannot drift apart.
 */
async function persistRecoveryPatch(
  jobId: string,
  patch: Partial<TranscriptionJob>,
  canPersist: () => boolean,
): Promise<boolean> {
  let saved = false;
  await serializePersist(async () => {
    if (!canPersist()) return;
    const patched = patchJobInSnapshots(queueRuntime.queueState, queueRuntime.persistedJobs, jobId, patch);
    saved = await writePersistedJobs(patched.persisted);
    if (!saved) return;
    queueRuntime.persistedJobs = patched.persisted;
    // The queue can change while storage writes: patch its CURRENT members, never resurrect a discard.
    queueRuntime.queueState = patchJobInSnapshots(queueRuntime.queueState, [], jobId, patch).queue;
  });
  return saved;
}

/** Persist the explicit merged-reflection fallback before telling the user Retry can save it. */
export async function persistMergedSubjectFallback(job: TranscriptionJob, error: unknown): Promise<boolean> {
  return persistRecoveryPatch(job.jobId, { subject: null }, () => {
    const live = queueRuntime.persistedJobs.find((candidate) => candidate.jobId === job.jobId);
    return Boolean(
      live
      && live.uid === job.uid
      && live.subject?.id === job.subject?.id
      && live.subject?.kind === job.subject?.kind
      && shouldRecoverMergedSubject(live, error),
    );
  });
}

/**
 * Drop a take's letter addressee, durably, after the server refused it (GOO-786). The take itself is
 * what matters: a retry then saves it as a plain take. Mirrors {@link persistMergedSubjectFallback},
 * and like it writes storage first and patches the runtime queue's CURRENT members only after, so a
 * failed write leaves the addressee on the job and a discard is never resurrected. Resolves false
 * when the job is gone or the write failed.
 */
export async function persistDroppedAddresseeFallback(jobId: string): Promise<boolean> {
  return persistRecoveryPatch(jobId, { addressee: null }, () =>
    queueRuntime.persistedJobs.some((candidate) => candidate.jobId === jobId));
}

/** Resolves false (after reporting) when the file could not be deleted; never rejects. */
export async function deleteWav(wavUri: string): Promise<boolean> {
  try {
    await FileSystem.deleteAsync(wavUri, { idempotent: true });
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'deleteWav' } });
    return false;
  }
}

/** List jobIds of every `recording-*.wav` currently on disk. */
export async function listRecordingWavJobIds(): Promise<string[]> {
  try {
    const dir = whisperCacheDir();
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      queueRuntime.wavListingUnreadable = false;
      return [];
    }
    const names = await FileSystem.readDirectoryAsync(dir);
    const pattern = new RegExp(`^${RECORDING_WAV_PREFIX}-(.+)\\.wav$`);
    const ids: string[] = [];
    for (const name of names) {
      const match = pattern.exec(name);
      if (match) ids.push(match[1]);
    }
    queueRuntime.wavListingUnreadable = false;
    return ids;
  } catch (e) {
    queueRuntime.wavListingUnreadable = true;
    Sentry.captureException(e, { tags: { flow: 'listRecordingWavs' } });
    return [];
  }
}

export { writePersistedJobs };
