import { isTakeOfEntry } from '../entryDeleteTakeLink';
import type { TranscriptionJob } from '../transcriptionQueue';

const take = (over: Partial<TranscriptionJob> = {}): TranscriptionJob =>
  ({ jobId: '3', uid: 'u1', createdAt: 1700, wavUri: 'file:///take.wav', durationSec: 5, promptId: null, ...over }) as TranscriptionJob;

// GOO-1040: the same equality the server refused the take on (submit_entry: client_submit_key;
// submit_audio_entry: audio_object_key), so a match is the server's own link, never a guess.
describe('isTakeOfEntry', () => {
  it('links a transcript submit by the entry’s client key', () => {
    expect(isTakeOfEntry(take(), { clientSubmitKey: '3-1700', audioObjectKey: null })).toBe(true);
    expect(isTakeOfEntry(take(), { clientSubmitKey: '3-1701', audioObjectKey: null })).toBe(false);
  });

  it('links an audio submit by the recording’s path under the take’s owner', () => {
    expect(isTakeOfEntry(take(), { clientSubmitKey: null, audioObjectKey: 'u1/3-1700.wav' })).toBe(true);
  });

  it('links an upload made before a proven merge re-owned the take', () => {
    expect(isTakeOfEntry(take({ uid: 'u1', mergedFrom: 'anon' }), { clientSubmitKey: null, audioObjectKey: 'anon/3-1700.wav' })).toBe(true);
  });

  it('does not link the same file name under another prefix, or with no owner to check', () => {
    expect(isTakeOfEntry(take(), { clientSubmitKey: null, audioObjectKey: 'u9/3-1700.wav' })).toBe(false);
    expect(isTakeOfEntry(take({ uid: null }), { clientSubmitKey: null, audioObjectKey: 'null/3-1700.wav' })).toBe(false);
    expect(isTakeOfEntry(take(), { clientSubmitKey: null, audioObjectKey: 'u1/3-17000.wav' })).toBe(false);
  });

  it('links nothing for an entry with neither key', () => {
    expect(isTakeOfEntry(take(), { clientSubmitKey: null, audioObjectKey: null })).toBe(false);
    expect(isTakeOfEntry(take(), { clientSubmitKey: '', audioObjectKey: '' })).toBe(false);
  });
});
