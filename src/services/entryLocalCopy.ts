/**
 * Whether a take of this entry still has its WAV on this phone (GOO-596's "A copy of the recording
 * is still on this phone."). A local fact: the server cannot know it.
 *
 * A take belongs to the entry when the drain marked it submitted for the entry, or when the
 * server's own key equality links it (entryDeleteTakeLink). Reads the jobs already in memory, so
 * the screen never touches the persisted queue or the drain's state. A file check that fails reads
 * as no copy: the line only ever claims a copy it saw.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { isTakeOfEntry, type EntryTakeKeys } from './entryDeleteTakeLink';
import { queueRuntime } from './transcriptionQueueRuntime';

export async function hasLocalRecording(entryId: string, keys: EntryTakeKeys): Promise<boolean> {
  const takes = queueRuntime.persistedJobs.filter(
    (job) => job.submittedEntryId === entryId || isTakeOfEntry(job, keys),
  );
  for (const take of takes) {
    try {
      if ((await FileSystem.getInfoAsync(take.wavUri)).exists) return true;
    } catch {
      // Unreadable: not seen, so not claimed.
    }
  }
  return false;
}
