// When the admit that was supposed to claim a just-uploaded `entry-audio`
// object fails, the uploader has to decide whether to delete that object. This
// module owns that decision as a pure predicate so the choice is testable
// independently of recording.ts's native-touching drain loop.
import { isExpectedGateRejection } from '../data/trial';

/**
 * Rejection message used when no transcription callback is wired yet. The admit
 * RPC is never issued in that case, so it belongs to the "provably not
 * admitted" set below. Exported so the thrower and this policy can never drift
 * apart on the exact string.
 */
export const TRANSCRIPTION_HANDLER_UNCONFIGURED = 'Transcription handler not configured';

/**
 * Exceptions `submit_audio_entry` raises BEFORE its `insert into public.entries`
 * (auth check, empty path, IDOR path-ownership check). Each one proves no entry
 * row exists — the function's transaction rolls back anything it touched first,
 * so there is nothing left pointing at the uploaded object.
 */
const PRE_INSERT_SERVER_REJECTIONS = new Set([
  'not_authenticated',
  'empty_storage_path',
  'storage_path_not_owned',
]);

function errorMessage(e: unknown): string {
  if (typeof e !== 'object' || e === null) return '';
  return (e as { message?: string }).message ?? '';
}

/**
 * Whether deleting the just-uploaded audio object is safe after `admit` failed.
 *
 * Returns `true` ONLY when the failure proves no entry references the object:
 * an expected trial/quota gate rejection, one of the server's pre-insert
 * rejections, or a local "no callback wired" rejection that never reached the
 * network.
 *
 * A timeout or a dropped connection proves nothing. `withStoreTimeout`
 * (src/store/journalStore.ts) rejects its promise but cannot cancel the
 * in-flight `submit_audio_entry` RPC, and `submit_audio_entry` is not
 * idempotent on `audio_path` — so the server may commit the entry after the
 * client has already given up. Deleting on those errors would strand a real
 * entry pointing at audio that no longer exists, and the worker's fetch would
 * 404 with no way to recover the recording.
 *
 * Deliberately fail-safe: an unrecognized error returns `false` and the object
 * is kept. A wrong `false` costs one stranded object in a private bucket; a
 * wrong `true` costs the user their recording.
 */
export function shouldDiscardUploadedAudio(e: unknown): boolean {
  if (isExpectedGateRejection(e)) return true;
  const message = errorMessage(e);
  return (
    message === TRANSCRIPTION_HANDLER_UNCONFIGURED ||
    PRE_INSERT_SERVER_REJECTIONS.has(message)
  );
}
