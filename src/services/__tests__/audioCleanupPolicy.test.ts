import { fromPostgrestError } from '../../utils/errors';
import {
  TRANSCRIPTION_HANDLER_UNCONFIGURED,
  isEntryDeletedRefusal,
  shouldDiscardUploadedAudio,
} from '../audioCleanupPolicy';
import { PurchaseSyncCancelledError, PurchaseUnconfirmedError } from '../purchaseSyncAdmission';

describe('shouldDiscardUploadedAudio', () => {
  describe('deletes when the admit provably never created an entry', () => {
    it('discards on an expected trial/quota gate rejection', () => {
      expect(shouldDiscardUploadedAudio(new Error('trial_exhausted'))).toBe(true);
      expect(shouldDiscardUploadedAudio(new Error('daily_quota_exceeded'))).toBe(true);
    });

    it('discards on the server rejections raised before the entries insert', () => {
      expect(shouldDiscardUploadedAudio(new Error('not_authenticated'))).toBe(true);
      expect(shouldDiscardUploadedAudio(new Error('empty_storage_path'))).toBe(true);
      expect(shouldDiscardUploadedAudio(new Error('storage_path_not_owned'))).toBe(true);
    });

    /**
     * GOO-429. The server suffixes a subject rejection with `_no_entry` when the
     * replay lookup found nothing, which is the only case where deleting the
     * uploaded object strands no entry. See the paired test below for the
     * un-suffixed forms, which must NOT discard.
     */
    it('discards on a subject rejection the server marked as having no entry row', () => {
      expect(shouldDiscardUploadedAudio(new Error('subject_not_owned_no_entry'))).toBe(true);
      expect(shouldDiscardUploadedAudio(new Error('subject_incomplete_no_entry'))).toBe(true);
      expect(shouldDiscardUploadedAudio(new Error('subject_kind_unknown_no_entry'))).toBe(true);
    });

    /**
     * The long cloud path reaches this predicate through `fromPostgrestError`, which renders
     * `${message} [code=…]`. An exact-set lookup recognised only the bare code, so on the cloud
     * path even a `_no_entry` code kept the upload and a later Discard left an orphaned Storage
     * object behind.
     */
    it('discards a code the cloud path wrapped with its PostgREST detail block', () => {
      expect(
        shouldDiscardUploadedAudio(new Error('subject_not_owned_no_entry [code=42501]')),
      ).toBe(true);
      expect(
        shouldDiscardUploadedAudio(
          new Error('subject_incomplete_no_entry [code=42501 details=row absent hint=retry]'),
        ),
      ).toBe(true);
      expect(shouldDiscardUploadedAudio({ message: 'storage_path_not_owned [code=42501]' })).toBe(
        true,
      );
    });

    // GOO-764: the gate codes arrive wrapped too, and were kept for that reason alone.
    it('discards a gate rejection the admit wrapped with its PostgREST detail block', () => {
      expect(shouldDiscardUploadedAudio(new Error('trial_exhausted [code=P0001]'))).toBe(true);
      expect(shouldDiscardUploadedAudio(new Error('daily_quota_exceeded [code=P0001]'))).toBe(true);
    });

    it('discards when no transcription callback was wired, so no RPC was sent', () => {
      expect(shouldDiscardUploadedAudio(new Error(TRANSCRIPTION_HANDLER_UNCONFIGURED))).toBe(true);
    });

    it('matches on a plain object, not just an Error instance', () => {
      expect(shouldDiscardUploadedAudio({ message: 'trial_exhausted' })).toBe(true);
      expect(shouldDiscardUploadedAudio({ message: 'storage_path_not_owned' })).toBe(true);
    });

    // GOO-764. An entitled take the server refused on every try, while the purchase travelled to
    // it. Its last admit was a trial refusal, and the gate raises that only on the fresh-insert
    // branch, where no entry references the object, so it proves what the gate itself proves.
    // Retry uploads the WAV afresh, so a kept object would only ever be orphaned.
    it('discards when a purchase never reached the server in time, on the strength of the refusal it ended on', () => {
      const refusal = fromPostgrestError({ message: 'trial_exhausted', code: 'P0001' });
      expect(shouldDiscardUploadedAudio(new PurchaseUnconfirmedError(refusal))).toBe(true);
    });

    // A take discarded while it waited. The discard deletes the WAV and the record, never the
    // object, and the refusal its last admit ended on proves no entry references it.
    it('discards when the take was discarded mid-wait, on the strength of the refusal it ended on', () => {
      const refusal = fromPostgrestError({ message: 'trial_exhausted', code: 'P0001' });
      expect(shouldDiscardUploadedAudio(new PurchaseSyncCancelledError(refusal))).toBe(true);
    });
  });

  describe('keeps the audio when the admit may have succeeded', () => {
    /**
     * Normalising the wrapper must not widen the match. The un-suffixed forms mean a failed
     * entry ALREADY references the object, so they keep the audio wrapped exactly as they do
     * bare — and an unknown code stays unknown rather than being rescued by the strip.
     */
    it('still keeps the un-suffixed forms when they arrive wrapped', () => {
      expect(shouldDiscardUploadedAudio(new Error('subject_not_owned [code=42501]'))).toBe(false);
      expect(shouldDiscardUploadedAudio(new Error('subject_incomplete [code=42501]'))).toBe(false);
      expect(shouldDiscardUploadedAudio(new Error('something_new [code=42501]'))).toBe(false);
    });

    it('only strips a trailing PostgREST detail block, not a bracketed server message', () => {
      expect(shouldDiscardUploadedAudio(new Error('subject_not_owned_no_entry [note=x]'))).toBe(
        false,
      );
      expect(
        shouldDiscardUploadedAudio(new Error('subject_not_owned_no_entry [code=1] trailing')),
      ).toBe(false);
    });

    it('keeps it on a client timeout — the RPC is not cancelled by the timer', () => {
      expect(shouldDiscardUploadedAudio(new Error('Saving timed out. Please try again.'))).toBe(
        false,
      );
    });

    it('keeps it on a network failure of unknown outcome', () => {
      expect(shouldDiscardUploadedAudio(new Error('Network request failed'))).toBe(false);
    });

    it('keeps a retry object on account mismatch because an earlier admit may reference it', () => {
      expect(shouldDiscardUploadedAudio(new Error('session_mismatch'))).toBe(false);
    });

    it('keeps it on an unrecognized server error', () => {
      expect(shouldDiscardUploadedAudio({ message: 'some_new_error', code: 'P0001' })).toBe(false);
    });

    it('keeps it for non-object rejections', () => {
      expect(shouldDiscardUploadedAudio('trial_exhausted')).toBe(false);
      expect(shouldDiscardUploadedAudio(null)).toBe(false);
      expect(shouldDiscardUploadedAudio(undefined)).toBe(false);
    });

    it('keeps it for an object with no message', () => {
      expect(shouldDiscardUploadedAudio({})).toBe(false);
    });

    // The proof is the refusal, not the wrapper: one that ended on anything else proves nothing.
    it('keeps it when the purchase wait ended on something that is not the trial refusal', () => {
      expect(shouldDiscardUploadedAudio(new PurchaseUnconfirmedError(new Error('Network request failed')))).toBe(false);
      expect(shouldDiscardUploadedAudio(new PurchaseUnconfirmedError(undefined))).toBe(false);
      expect(shouldDiscardUploadedAudio(new PurchaseSyncCancelledError(new Error('Network request failed')))).toBe(false);
      expect(shouldDiscardUploadedAudio(new PurchaseSyncCancelledError(undefined))).toBe(false);
    });

    /**
     * GOO-429. These three come from `assert_subject_owned`, and the obvious
     * reading — they are raised before the insert, so no row can exist — is
     * wrong in a way that would cost a user their recording.
     *
     * `submit_audio_entry` selects an existing entry on this exact
     * `audio_object_key` first. If it finds one that is not 'failed' it returns
     * that id and never raises. If it finds a FAILED one it sets `v_re_admit`
     * and falls THROUGH to `perform public.assert_subject_owned(...)`
     * (20260808000002_entry_subject_reference.sql:391-406). A raise there rolls
     * back only the current transaction; the failed entry was committed by an
     * earlier one and still points at the uploaded object.
     *
     * Reachable: reflect on a part, have the duplicate-detection stage merge
     * that part away, then retry a take that previously failed. The client sees
     * `subject_not_owned` while a real entry references the audio.
     *
     * The server distinguishes the two by suffixing the fresh case with
     * `_no_entry` (migration 20260812000001). These bare forms are the re-admit
     * case and must never be added to the discard set — doing so is the
     * data-loss bug the suffix exists to prevent.
     */
    it('keeps it on a subject-ownership rejection, which does not prove the entry is absent', () => {
      expect(shouldDiscardUploadedAudio(new Error('subject_not_owned'))).toBe(false);
      expect(shouldDiscardUploadedAudio(new Error('subject_incomplete'))).toBe(false);
      expect(shouldDiscardUploadedAudio(new Error('subject_kind_unknown'))).toBe(false);
    });
  });
});

describe('isEntryDeletedRefusal (GOO-1040)', () => {
  it('recognises entry_deleted bare and as fromPostgrestError renders it', () => {
    expect(isEntryDeletedRefusal(new Error('entry_deleted'))).toBe(true);
    expect(isEntryDeletedRefusal(fromPostgrestError({ message: 'entry_deleted', code: 'P0001', details: '', hint: '' }))).toBe(true);
  });

  it.each([
    ['another rejection', new Error('storage_path_not_owned')],
    ['a code merely starting like it', new Error('entry_deleted_extra')],
    ['a non-object', 'entry_deleted'],
    ['null', null],
  ])('ignores %s', (_label, error) => {
    expect(isEntryDeletedRefusal(error)).toBe(false);
  });
});
