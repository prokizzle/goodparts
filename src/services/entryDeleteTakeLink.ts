/**
 * Which of this phone's takes held as 'entry_deleting' belong to the entry being deleted (GOO-1040).
 *
 * The server refuses a take as entry_deleting on one equality, and this repeats it: submit_entry
 * matches `entries.client_submit_key` against the take's client key (storageObjectKey), and
 * submit_audio_entry matches `entries.audio_object_key` against the path the take uploaded to,
 * `<uploader uid>/<storageObjectKey>.wav` (createEntryAudioUploadUrl). Both columns are unique per
 * account, so a take that matches was refused for this entry and no other. The uploader is the
 * take's owner, or, for a take a proven merge re-owned after its upload, the account it was
 * recorded under (mergedFrom). Any other prefix is not linked: a take not linked is left alone,
 * never removed on a guess.
 *
 * Pure. The keys come from the entry the screen offered the delete for (entries.client_submit_key
 * and audio_object_key, read with the feed), so the link holds after the row is gone too. The
 * audio key carries the account's uid: it is compared in memory and never reported.
 */
import { storageObjectKey, type TranscriptionJob } from './transcriptionQueue';

export interface EntryTakeKeys {
  clientSubmitKey: string | null;
  audioObjectKey: string | null;
}

export function isTakeOfEntry(
  job: Pick<TranscriptionJob, 'jobId' | 'createdAt' | 'uid' | 'mergedFrom'>,
  keys: EntryTakeKeys,
): boolean {
  const key = storageObjectKey(job);
  if (keys.clientSubmitKey && keys.clientSubmitKey === key) return true;
  if (!keys.audioObjectKey) return false;
  const uploaders = [job.uid, job.mergedFrom].filter((owner): owner is string => !!owner);
  return uploaders.some((owner) => keys.audioObjectKey === `${owner}/${key}.wav`);
}
