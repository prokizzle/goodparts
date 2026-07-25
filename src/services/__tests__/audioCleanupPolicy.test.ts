import {
  TRANSCRIPTION_HANDLER_UNCONFIGURED,
  shouldDiscardUploadedAudio,
} from '../audioCleanupPolicy';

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

    it('discards when no transcription callback was wired, so no RPC was sent', () => {
      expect(shouldDiscardUploadedAudio(new Error(TRANSCRIPTION_HANDLER_UNCONFIGURED))).toBe(true);
    });

    it('matches on a plain object, not just an Error instance', () => {
      expect(shouldDiscardUploadedAudio({ message: 'trial_exhausted' })).toBe(true);
      expect(shouldDiscardUploadedAudio({ message: 'storage_path_not_owned' })).toBe(true);
    });
  });

  describe('keeps the audio when the admit may have succeeded', () => {
    it('keeps it on a client timeout — the RPC is not cancelled by the timer', () => {
      expect(shouldDiscardUploadedAudio(new Error('Saving timed out — please try again.'))).toBe(
        false,
      );
    });

    it('keeps it on a network failure of unknown outcome', () => {
      expect(shouldDiscardUploadedAudio(new Error('Network request failed'))).toBe(false);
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
  });
});
