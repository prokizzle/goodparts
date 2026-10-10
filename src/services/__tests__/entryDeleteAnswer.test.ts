import {
  isOwnAudioKey,
  parseBeginEntryDeleteAnswer,
  parseCancelEntryDeleteAnswer,
  parseEntryDeleteAnswer,
} from '../entryDeleteAnswer';

describe('parseEntryDeleteAnswer', () => {
  it('reads a deleted answer with its artifacts in order', () => {
    expect(
      parseEntryDeleteAnswer('delete_entry', {
        entry_id: 'entry-1',
        outcome: 'deleted',
        artifacts: [
          { artifact: 'entry', status: 'removed', count: 1 },
          { artifact: 'provider_transcript', status: 'requested_unconfirmed', count: 1 },
          { artifact: 'synthesis', status: 'queued', count: 0 },
        ],
      }),
    ).toEqual({
      entryId: 'entry-1',
      outcome: 'deleted',
      refusal: null,
      artifacts: [
        { artifact: 'entry', status: 'removed', count: 1 },
        { artifact: 'provider_transcript', status: 'requested_unconfirmed', count: 1 },
        { artifact: 'synthesis', status: 'queued', count: 0 },
      ],
    });
  });

  it('reads a status or count it does not know as unknown and zero, never as removed', () => {
    const answer = parseEntryDeleteAnswer('verify_entry_deleted', {
      entry_id: 'entry-1',
      outcome: 'deleted_with_residue',
      artifacts: [{ artifact: 'memory', status: 'brand_new_status', count: 'two' }],
    });
    expect(answer.artifacts).toEqual([{ artifact: 'memory', status: 'unknown', count: 0 }]);
  });

  it('keeps the refusal code on a refused answer, and names one with no code', () => {
    expect(
      parseEntryDeleteAnswer('delete_entry', { entry_id: 'entry-1', outcome: 'refused', refusal: 'delete_not_begun', artifacts: [] })
        .refusal,
    ).toBe('delete_not_begun');
    expect(parseEntryDeleteAnswer('delete_entry', { outcome: 'refused', artifacts: [] })).toEqual({
      entryId: '',
      outcome: 'refused',
      refusal: 'unknown_refusal',
      artifacts: [],
    });
    expect(parseEntryDeleteAnswer('delete_entry', { outcome: 'refused', refusal: '', artifacts: [] }).refusal).toBe(
      'unknown_refusal',
    );
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a string', 'deleted'],
    ['an unknown outcome', { outcome: 'begun', artifacts: [] }],
    ['no artifact list', { outcome: 'deleted' }],
    ['an artifact with no name', { outcome: 'deleted', artifacts: [{ status: 'removed', count: 1 }] }],
    ['an artifact that is not an object', { outcome: 'deleted', artifacts: [7] }],
  ])('throws on %s', (_label, data) => {
    expect(() => parseEntryDeleteAnswer('delete_entry', data)).toThrow('delete_entry returned an unexpected response');
  });
});

describe('parseBeginEntryDeleteAnswer', () => {
  it('reads the recording key, trimmed, or null when there is none', () => {
    expect(parseBeginEntryDeleteAnswer({ entry_id: 'entry-1', outcome: 'begun', audio_object_key: ' u1/a.wav ' })).toEqual({
      outcome: 'begun',
      audioObjectKey: 'u1/a.wav',
    });
    expect(parseBeginEntryDeleteAnswer({ outcome: 'begun', audio_object_key: null })).toEqual({
      outcome: 'begun',
      audioObjectKey: null,
    });
    expect(parseBeginEntryDeleteAnswer({ outcome: 'begun', audio_object_key: '  ' })).toEqual({
      outcome: 'begun',
      audioObjectKey: null,
    });
  });

  it('reads a refusal', () => {
    expect(parseBeginEntryDeleteAnswer({ outcome: 'refused', refusal: 'entry_in_flight', artifacts: [] })).toEqual({
      outcome: 'refused',
      refusal: 'entry_in_flight',
    });
  });

  it('throws on anything else', () => {
    expect(() => parseBeginEntryDeleteAnswer({ outcome: 'deleted' })).toThrow('begin_entry_delete returned an unexpected response');
    expect(() => parseBeginEntryDeleteAnswer(null)).toThrow('begin_entry_delete returned an unexpected response');
  });
});

describe('parseCancelEntryDeleteAnswer', () => {
  it('reads cancelled and refused, and throws on anything else', () => {
    expect(parseCancelEntryDeleteAnswer({ entry_id: 'entry-1', outcome: 'cancelled' })).toEqual({ outcome: 'cancelled' });
    expect(parseCancelEntryDeleteAnswer({ outcome: 'refused', refusal: 'entry_not_found' })).toEqual({
      outcome: 'refused',
      refusal: 'entry_not_found',
    });
    expect(() => parseCancelEntryDeleteAnswer({ outcome: 'begun' })).toThrow('cancel_entry_delete returned an unexpected response');
  });
});

describe('isOwnAudioKey', () => {
  it('is true only for a key under this account’s own prefix', () => {
    expect(isOwnAudioKey('u1/take.wav', 'u1')).toBe(true);
    expect(isOwnAudioKey('u2/take.wav', 'u1')).toBe(false);
    expect(isOwnAudioKey('u1x/take.wav', 'u1')).toBe(false);
    expect(isOwnAudioKey('/take.wav', '')).toBe(false);
  });
});
