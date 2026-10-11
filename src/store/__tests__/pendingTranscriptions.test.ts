import {
  add,
  fail,
  markOffline,
  markPaused,
  resolve,
  type PendingTranscription,
} from '../pendingTranscriptions';

const card = (over: Partial<PendingTranscription> = {}): PendingTranscription => ({
  jobId: '1',
  durationSec: 12,
  promptId: null,
  createdAt: 1_000,
  status: 'transcribing',
  ...over,
});

describe('add (upsert by jobId)', () => {
  it('appends a brand-new jobId to the end', () => {
    const list = [card({ jobId: '1' })];
    const next = add(list, card({ jobId: '2', createdAt: 2_000 }));
    expect(next).toHaveLength(2);
    expect(next.map((c) => c.jobId)).toEqual(['1', '2']);
    expect(next).not.toBe(list); // new array
    expect(list).toHaveLength(1); // input untouched
  });

  it('replaces an existing jobId in place (stable position, clears error)', () => {
    const list = [
      card({ jobId: 'a', createdAt: 100 }),
      card({ jobId: 'b', createdAt: 200, status: 'failed', error: 'boom' }),
      card({ jobId: 'c', createdAt: 300 }),
    ];
    const retried = card({ jobId: 'b', createdAt: 200, status: 'transcribing' });
    const next = add(list, retried);
    expect(next).toHaveLength(3);
    expect(next.map((c) => c.jobId)).toEqual(['a', 'b', 'c']); // order stable
    expect(next[1]).toBe(retried); // replaced in place
    expect(next[1].status).toBe('transcribing');
    expect(next[1].error).toBeUndefined();
    expect(next[0]).toBe(list[0]); // untouched card kept by reference
  });
});

describe('fail', () => {
  it('flips the matching card to failed with the error, leaving others untouched', () => {
    const list = [card({ jobId: '1' }), card({ jobId: '2' })];
    const next = fail(list, '1', 'Couldn’t transcribe');
    expect(next[0]).toEqual({ ...list[0], status: 'failed', error: 'Couldn’t transcribe' });
    expect(next[1]).toBe(list[1]); // non-matching untouched (same ref)
    expect(next).not.toBe(list);
  });

  it('returns the SAME list reference when jobId is absent', () => {
    const list = [card({ jobId: '1' })];
    const next = fail(list, 'missing', 'nope');
    expect(next).toBe(list); // no allocation → no needless subscriber re-render
  });
});

describe('markOffline', () => {
  it('flips the matching card to offline, leaving others untouched', () => {
    const list = [card({ jobId: '1' }), card({ jobId: '2' })];
    const next = markOffline(list, '1');
    expect(next[0]).toEqual({ ...list[0], status: 'offline' });
    expect(next[1]).toBe(list[1]); // non-matching untouched (same ref)
    expect(next).not.toBe(list);
  });

  it('returns the SAME list reference when jobId is absent', () => {
    const list = [card({ jobId: '1' })];
    const next = markOffline(list, 'missing');
    expect(next).toBe(list);
  });
});

describe('markPaused (GOO-1019)', () => {
  it('flips the matching card to paused, leaving others untouched', () => {
    const list = [card({ jobId: '1' }), card({ jobId: '2' })];
    const next = markPaused(list, '1');
    expect(next[0]).toEqual({ ...list[0], status: 'paused' });
    expect(next[1]).toBe(list[1]);
    expect(list[0].status).toBe('transcribing'); // the input is not mutated
  });

  it('returns the SAME list reference when jobId is absent', () => {
    const list = [card({ jobId: '1' })];
    expect(markPaused(list, 'missing')).toBe(list);
  });
});

describe('resolve', () => {
  it('removes the matching card (success handoff / discard)', () => {
    const list = [card({ jobId: '1' }), card({ jobId: '2' })];
    const next = resolve(list, '1');
    expect(next.map((c) => c.jobId)).toEqual(['2']);
    expect(next).not.toBe(list);
  });

  it('returns the SAME list reference when jobId is absent', () => {
    const list = [card({ jobId: '1' })];
    const next = resolve(list, 'missing');
    expect(next).toBe(list);
  });
});
