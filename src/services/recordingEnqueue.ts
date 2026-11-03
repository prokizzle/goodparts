import type { ReflectSubjectRef } from '../data/reflectSubject';
import type { UnsentLetterAddressee } from './unsentLetterAddressee';
import * as FileSystem from 'expo-file-system/legacy';
import { File, FileMode } from 'expo-file-system';
import { wavFileChunks } from './wav';
import { writeWavChunks } from './wavWrite';
import { queueAfterPersistAdd, restampMergedJobs } from './transcriptionQueue';
import { ensureTranscriptionStartup } from './recordingTranscriptionStartup';
import { PCM_SAMPLE_RATE } from './recordingUtils';
import { whisperCacheDir, wavPathForJob } from './recordingPaths';
import { nextJobId, queueRuntime } from './transcriptionQueueRuntime';
import { deleteWav, persistAddJob } from './transcriptionPersistence';
import { activeUid, drainTranscriptions, notifyPending } from './transcriptionDrain';

/** Write a stopped take and admit its durable job before the background drain starts. */
export async function enqueueTranscription(
  chunks: Uint8Array[],
  durationSec: number,
  promptId: string | null,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
  addressee: UnsentLetterAddressee | null,
  onPersistFailure: () => void,
): Promise<boolean> {
  // Only a capture that retained its first non-empty PCM buffer can be finalized.
  const wavChunks = wavFileChunks(chunks, PCM_SAMPLE_RATE)!;

  // Seed the sequence past persisted jobs before minting an id, so this stop cannot
  // collide with a job the startup sweep is still rehydrating.
  await ensureTranscriptionStartup();
  const jobId = nextJobId();
  const wavUri = wavPathForJob(jobId);
  // The job and pending card share one timestamp for stable feed ordering and recovery.
  const createdAt = Date.now();

  await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true });
  // Stream the WAV through a FileHandle instead of a base64 string: the peak transient stays at one
  // write batch (about 1 MB) rather than a full-file string and Uint8Array. The batches yield to the
  // event loop between writes, so a long take no longer freezes the UI after Stop (goodparts-bs5).
  const wavFile = new File(wavUri);
  wavFile.create({ overwrite: true, intermediates: true });
  const handle = wavFile.open(FileMode.Truncate);
  try {
    await writeWavChunks(handle, wavChunks);
  } finally {
    handle.close();
  }

  // Stamp the account from recording start, not the live session after these stop-path awaits;
  // otherwise switching accounts here could admit the old take into the new account (GOO-557).
  // A proven anonymous-account merge is the one exception: the take belongs to the destination
  // account, but its consent still comes from the account that recorded it (GOO-526, GOO-654).
  // Restamp before and after persistence so a merge landing on the serialized write chain keeps
  // both the durable and runtime copies aligned.
  const [job] = restampMergedJobs(
    [{ jobId, wavUri, durationSec, promptId, subject, ...(addressee ? { addressee } : {}), createdAt, uid: ownerUid ?? activeUid() }],
    queueRuntime.mergedOwners,
  );
  const persisted = await persistAddJob(job);
  // A merge may land while persistence is queued; keep the runtime copy aligned with disk.
  const queued = restampMergedJobs([job], queueRuntime.mergedOwners)[0];
  queueRuntime.queueState = queueAfterPersistAdd(queueRuntime.queueState, queued, persisted);
  if (!persisted) {
    await deleteWav(wavUri);
    onPersistFailure();
    return false;
  }
  notifyPending(queued);
  void drainTranscriptions();
  return true;
}
