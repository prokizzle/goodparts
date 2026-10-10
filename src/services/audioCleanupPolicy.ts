// When the admit that was supposed to claim a just-uploaded `entry-audio`
// object fails, the uploader has to decide whether to delete that object. This
// module owns that decision as a pure predicate so the choice is testable
// independently of recording.ts's native-touching drain loop.
import { isExpectedGateRejection, isTrialExhaustedError } from '../data/trial';
import { withoutPostgrestDetail } from '../utils/errors';
import { PurchaseSyncCancelledError, PurchaseUnconfirmedError } from './purchaseSyncAdmission';

/**
 * Rejection message used when no transcription callback is wired yet. The admit
 * RPC is never issued in that case, so it belongs to the "provably not
 * admitted" set below. Exported so the thrower and this policy can never drift
 * apart on the exact string.
 */
export const TRANSCRIPTION_HANDLER_UNCONFIGURED = 'Transcription handler not configured';

/** The admit refusal for a take whose entry was deleted (GOO-1040). */
export const ENTRY_DELETED_REFUSAL = 'entry_deleted';

/**
 * Rejections that prove NO entry row anywhere references the uploaded object.
 *
 * The test is NOT "raised before the insert", which is the natural way to say it
 * and is wrong. `submit_audio_entry` looks for an existing entry on this exact
 * `audio_object_key` partway through, and on a failed one falls through to
 * re-admit it (20260808000002_entry_subject_reference.sql:391-401 in
 * feeling-mindful-supabase). A raise positioned after that lookup is still
 * "pre-insert" — this transaction inserts nothing and rolls back — yet a row
 * committed by an EARLIER transaction may already point at the object. Deleting
 * on such a code strands that entry on missing audio, which is the expensive
 * direction of this decision.
 *
 * These three qualify because they are raised at the very top of the function,
 * before the lookup, and each is a pure function of the caller's identity and
 * the path (:381, :384, :388). If a prior admit of this same path by this same
 * caller had happened, it would have failed the identical check, so no committed
 * row for this key can exist.
 *
 * A code is admissible here only if it holds under BOTH branches of that
 * lookup. `assert_subject_owned` sits after it and so cannot say on its own —
 * which is why the server tells us which branch it was on, by suffixing the
 * codes it raises when no row exists yet (`_no_entry`). The un-suffixed forms
 * mean a failed entry already references the object and MUST be kept; they are
 * deliberately absent from this set and pinned by regression tests.
 *
 * The suffix marks the SAFE case rather than the dangerous one on purpose: an
 * unrecognized message falls through to `false` and keeps the audio, so a code
 * added server-side that nobody classified here fails closed.
 *
 * Kept in sync with supabase/manifests/admit-rejection-codes.json in the
 * feeling-mindful-supabase repo, which a CI check there regenerates from the
 * migrations — see the manifest test alongside this module.
 */
/**
 * A code qualifies only when it proves no entry row AND is not RECOVERABLE.
 *
 * Those are different questions and they came apart for the first time with
 * `account_claimed` (GOO-594). `provesNoEntryRow` asks about the database —
 * would deleting the object strand an entry? For `account_claimed` no row
 * exists, so deleting is safe by that test. But the take has not been stored
 * at all: the caller's anonymous account was claimed mid-flight, and signing
 * in again and resubmitting would succeed. Deleting the audio there destroys a
 * recording the user could still have kept, which is the same loss GOO-594
 * closed on the server, arriving by the client instead.
 *
 * Every code below is terminal — bad input, wrong caller, unowned path. No
 * retry helps, so the object is dead weight and discarding it is right.
 */
export const PRE_INSERT_SERVER_REJECTIONS = new Set([
  'not_authenticated',
  'empty_storage_path',
  'storage_path_not_owned',
  'subject_incomplete_no_entry',
  'subject_kind_unknown_no_entry',
  'subject_not_owned_no_entry',
  // GOO-1040: the take's entry was deleted, and its tombstone refuses every later admit of the key.
  ENTRY_DELETED_REFUSAL,
]);

function errorMessage(e: unknown): string {
  if (typeof e !== 'object' || e === null) return '';
  return (e as { message?: string }).message ?? '';
}

/*
 * The PostgREST detail block `fromPostgrestError` appends is stripped before the lookup below, so
 * a wrapped code still matches.
 *
 * The long cloud path (an async upload, where `runAsyncCloudUpload` consults this after
 * `submitAudioEntry` throws) goes through `fromPostgrestError`, which renders
 * `${message} [code=42501]`. An exact-set lookup recognised only the bare code, so on the cloud
 * path even a `_no_entry` code — the codes that PROVE no server row references the object — fell
 * through to `false` and the upload was retained. A later Discard then removes only the local WAV,
 * leaving an orphaned Storage object behind per failure.
 *
 * Deliberately does NOT relax the match in any other way. The suffix convention is what makes
 * this predicate safe: `subject_not_owned_no_entry` proves no entry row exists, while the
 * un-suffixed `subject_not_owned` means a failed entry already references the object and the
 * audio MUST be kept. Normalising only the wrapper keeps those two as distinct as they were, and
 * an unrecognised message still falls through to `false`.
 */

/**
 * Whether deleting the just-uploaded audio object is safe after `admit` failed.
 *
 * Returns `true` ONLY when the failure proves no entry references the object:
 * an expected trial/quota gate rejection, one of the server's pre-insert
 * rejections, or a local "no callback wired" rejection that never reached the
 * network. A `PurchaseUnconfirmedError` counts when its cause, the refusal its
 * last admit ended on, is the trial gate's (GOO-764): that refusal proves the
 * same as the gate itself, and Retry uploads the WAV afresh. So does a
 * `PurchaseSyncCancelledError`, a take discarded while it waited: the discard
 * deletes the WAV and the record but never the object, so it goes here.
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
  if (e instanceof PurchaseUnconfirmedError || e instanceof PurchaseSyncCancelledError) {
    return isTrialExhaustedError(e.cause);
  }
  const message = withoutPostgrestDetail(errorMessage(e));
  return (
    message === TRANSCRIPTION_HANDLER_UNCONFIGURED ||
    PRE_INSERT_SERVER_REJECTIONS.has(message)
  );
}

/**
 * Whether an admit failed because the take's entry was deleted (GOO-1040), bare or as
 * fromPostgrestError renders it. No retry can admit the take again, so the drain removes it.
 */
export function isEntryDeletedRefusal(e: unknown): boolean {
  return withoutPostgrestDetail(errorMessage(e)) === ENTRY_DELETED_REFUSAL;
}
