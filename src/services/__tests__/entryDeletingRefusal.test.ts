import { ENTRY_DELETING_REFUSAL, isEntryDeletingCard, isEntryDeletingRefusal } from '../entryDeletingRefusal';
import { fromPostgrestError } from '../../utils/errors';

// GOO-1040: PR1 refuses submit_entry, submit_audio_entry and reanalyze_entry with entry_deleting
// while the entry carries a delete stamp. That is the server working as designed, not a fault.
describe('entry_deleting refusal', () => {
  it('is the server’s exact code', () => {
    expect(ENTRY_DELETING_REFUSAL).toBe('entry_deleting');
  });

  it('matches the bare code and the form fromPostgrestError renders', () => {
    expect(isEntryDeletingRefusal(new Error('entry_deleting'))).toBe(true);
    expect(
      isEntryDeletingRefusal(fromPostgrestError({ message: 'entry_deleting', code: 'P0001', details: '', hint: '' })),
    ).toBe(true);
  });

  it('never matches entry_deleted, another message or a non-error', () => {
    expect(isEntryDeletingRefusal(new Error('entry_deleted'))).toBe(false);
    expect(isEntryDeletingRefusal(new Error('entry_deleting_soon'))).toBe(false);
    expect(isEntryDeletingRefusal('entry_deleting')).toBe(false);
    expect(isEntryDeletingRefusal(null)).toBe(false);
  });

  it('names a failed card whose line is that refusal, and nothing else', () => {
    expect(isEntryDeletingCard({ status: 'failed', error: 'entry_deleting [code=P0001]' })).toBe(true);
    expect(isEntryDeletingCard({ status: 'failed', error: 'entry_deleting' })).toBe(true);
    expect(isEntryDeletingCard({ status: 'failed', error: 'Transcription failed' })).toBe(false);
    expect(isEntryDeletingCard({ status: 'failed' })).toBe(false);
    expect(isEntryDeletingCard({ status: 'offline', error: 'entry_deleting' })).toBe(false);
  });
});
