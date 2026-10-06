import { supabase } from './config';
import {
  AUDIO_PURGE_CONFIRMED,
  audioPurgeUnconfirmed,
  type AudioPurgeOutcome,
} from '../services/audioPurgeOutcome';

/**
 * Remove any audio still sitting in the private `entry-audio` bucket for this user.
 *
 * Normally there is none: the worker deletes each object as soon as its transcription is
 * submitted. But that cleanup is deliberately non-throwing — failing a submission over a
 * cleanup error would be worse — so a take whose transcription failed can leave its object
 * behind, and nothing else ever removes it.
 *
 * This has to happen from the CLIENT, and via the Storage API rather than SQL, which is not
 * a stylistic preference. Supabase installs a `protect_delete()` trigger on `storage.objects`
 * that rejects direct deletes outright ("Direct deletion from storage tables is not allowed"),
 * and it is right to: the row is only metadata, so deleting it would strand the actual bytes
 * in the object store instead of removing them. The bucket's own RLS grants the user delete
 * on their `{uid}/` prefix, so the client is the one party that can do this properly.
 *
 * Best-effort by the same reasoning as the worker's cleanup, but pointed the other way: a
 * user who asked to be deleted must not be blocked from it because a storage call failed.
 * Returns rather than throws; the caller proceeds to the account delete either way.
 */
export async function purgeOwnAudio(userId: string): Promise<AudioPurgeOutcome> {
  // `list` caps at 100 per call and silently returns only the first page, so a single call
  // would leave the 101st object behind while reporting success. That looks like a
  // theoretical limit — audio is transient, so a healthy account has zero — but this
  // function exists precisely for the accounts that are NOT healthy, where cleanup has been
  // failing and objects have accumulated. The unbounded case is the whole point of it.
  const PAGE = 100;
  // Bounded so a `remove` that fails silently cannot spin forever re-listing the same page.
  // 100 pages is 10k objects, far past anything an account should ever hold.
  const MAX_PAGES = 100;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      // Always offset 0, never `page * PAGE`. Each pass deletes what it just listed, so the
      // next unprocessed object shifts down into the first slot — advancing the offset would
      // step over exactly the objects the previous remove failed to take.
      const { data, error } = await supabase.storage
        .from('entry-audio')
        .list(userId, { limit: PAGE, offset: 0 });
      // A list failure is NOT an empty bucket. Treating the two alike is what let a deletion
      // report success while every object survived; the caller needs to be able to tell them
      // apart even though neither stops the deletion.
      if (error) return audioPurgeUnconfirmed('list-failed');
      if (!data || data.length === 0) return AUDIO_PURGE_CONFIRMED;
      const { error: removeError } = await supabase.storage
        .from('entry-audio')
        .remove(data.map((o) => `${userId}/${o.name}`));
      // Previously discarded. A rejected removal means those objects are still there, and
      // saying otherwise is the whole defect.
      if (removeError) return audioPurgeUnconfirmed('remove-failed');
      // A short page means that was the last of them.
      if (data.length < PAGE) return AUDIO_PURGE_CONFIRMED;
    }
    // Every page was full and the ceiling was reached: more objects remain than we walked.
    return audioPurgeUnconfirmed('page-limit');
  } catch {
    // Still swallowed — the account deletion is the thing the user asked for, and it must
    // not be held hostage to a bucket listing. But it is now reported rather than erased:
    // delete_account registers the residue server-side, and the caller says "not confirmed"
    // instead of "done".
    return audioPurgeUnconfirmed('threw');
  }
}
