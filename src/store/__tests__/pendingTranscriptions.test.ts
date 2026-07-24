import {
  add,
  fail,
  markOffline,
  resolve,
  mergeForFeed,
  type FeedItem,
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

describe('mergeForFeed', () => {
  it('returns entries only when pending is empty', () => {
    const entries = [{ id: 'e1' }, { id: 'e2' }];
    const feed = mergeForFeed([], entries);
    expect(feed).toEqual<FeedItem<{ id: string }>[]>([
      { kind: 'entry', value: { id: 'e1' } },
      { kind: 'entry', value: { id: 'e2' } },
    ]);
  });

  it('returns empty for empty pending and empty entries', () => {
    expect(mergeForFeed<{ id: string }>([], [])).toEqual([]);
  });

  it('sorts pending by createdAt DESC and places them above entries', () => {
    const older = card({ jobId: 'old', createdAt: 100 });
    const newer = card({ jobId: 'new', createdAt: 300 });
    const middle = card({ jobId: 'mid', createdAt: 200 });
    const entries = [{ id: 'e1' }];

    const feed = mergeForFeed([older, newer, middle], entries);

    expect(feed).toEqual<FeedItem<{ id: string }>[]>([
      { kind: 'pending', value: newer },
      { kind: 'pending', value: middle },
      { kind: 'pending', value: older },
      { kind: 'entry', value: { id: 'e1' } },
    ]);
  });

  it('dedups pending by jobId, first-wins', () => {
    const first = card({ jobId: 'dup', createdAt: 100, durationSec: 1 });
    const second = card({ jobId: 'dup', createdAt: 100, durationSec: 999 });
    const feed = mergeForFeed([first, second], [] as { id: string }[]);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toEqual({ kind: 'pending', value: first });
  });

  it('keeps transcribing, failed, and offline cards but drops any other status', () => {
    const transcribing = card({ jobId: 't', createdAt: 400 });
    const failed = card({ jobId: 'f', createdAt: 300, status: 'failed', error: 'x' });
    const offline = card({ jobId: 'o', createdAt: 200, status: 'offline' });
    // Simulate a stray status that must be filtered out (defensive branch).
    const done = { ...card({ jobId: 'd', createdAt: 100 }), status: 'done' } as unknown as PendingTranscription;

    const feed = mergeForFeed([transcribing, failed, offline, done], [] as { id: string }[]);

    expect(feed).toEqual<FeedItem<{ id: string }>[]>([
      { kind: 'pending', value: transcribing },
      { kind: 'pending', value: failed },
      { kind: 'pending', value: offline },
    ]);
  });
});
