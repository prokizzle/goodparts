import {
  TranscriptionJob,
  QueueState,
  initialQueueState,
  enqueue,
  startNext,
  complete,
  fail,
  defer,
  hydrate,
  orphanWavJobIds,
  storageObjectKey,
  isAlreadySubmitted,
} from '../transcriptionQueue';

/** Deterministic job builder — no Date.now/random; createdAt is passed in. */
function makeJob(jobId: string, overrides: Partial<TranscriptionJob> = {}): TranscriptionJob {
  return {
    jobId,
    wavUri: `file:///whisper/recording-${jobId}.wav`,
    durationSec: 12,
    promptId: null,
    createdAt: Number(jobId) * 1000,
    ...overrides,
  };
}

describe('initialQueueState', () => {
  it('is an empty queue with nothing active', () => {
    expect(initialQueueState()).toEqual({ queue: [], activeId: null });
  });

  it('returns a fresh object each call (not a shared singleton)', () => {
    expect(initialQueueState()).not.toBe(initialQueueState());
  });
});

describe('enqueue', () => {
  it('appends a job in FIFO order', () => {
    let state = initialQueueState();
    const a = makeJob('1');
    const b = makeJob('2');
    state = enqueue(state, a);
    state = enqueue(state, b);
    expect(state.queue).toEqual([a, b]);
  });

  it('never sets activeId (enqueue does not start work)', () => {
    const state = enqueue(initialQueueState(), makeJob('1'));
    expect(state.activeId).toBeNull();
  });

  it('does not mutate the input state', () => {
    const state = initialQueueState();
    const next = enqueue(state, makeJob('1'));
    expect(state.queue).toEqual([]);
    expect(next).not.toBe(state);
    expect(next.queue).not.toBe(state.queue);
  });

  it('is idempotent by jobId — a duplicate id returns the same state unchanged', () => {
    const first = enqueue(initialQueueState(), makeJob('1'));
    const dup = enqueue(first, makeJob('1', { durationSec: 99 }));
    expect(dup).toBe(first);
    expect(dup.queue).toHaveLength(1);
    expect(dup.queue[0].durationSec).toBe(12);
  });

  it('preserves an existing activeId when appending a new job', () => {
    const base: QueueState = { queue: [makeJob('1')], activeId: '1' };
    const next = enqueue(base, makeJob('2'));
    expect(next.activeId).toBe('1');
    expect(next.queue.map((j) => j.jobId)).toEqual(['1', '2']);
  });
});

describe('startNext', () => {
  it('picks the head and marks it active when idle and non-empty', () => {
    const a = makeJob('1');
    const b = makeJob('2');
    const { state, job } = startNext({ queue: [a, b], activeId: null });
    expect(job).toBe(a);
    expect(state.activeId).toBe('1');
    // Active job REMAINS at queue[0] while running.
    expect(state.queue).toEqual([a, b]);
  });

  it('no-ops when a job is already active (single-flight)', () => {
    const input: QueueState = { queue: [makeJob('1'), makeJob('2')], activeId: '1' };
    const { state, job } = startNext(input);
    expect(job).toBeNull();
    expect(state).toBe(input);
  });

  it('no-ops when the queue is empty', () => {
    const input: QueueState = { queue: [], activeId: null };
    const { state, job } = startNext(input);
    expect(job).toBeNull();
    expect(state).toBe(input);
  });

  it('does not mutate the input state when picking', () => {
    const input: QueueState = { queue: [makeJob('1')], activeId: null };
    const { state } = startNext(input);
    expect(input.activeId).toBeNull();
    expect(state).not.toBe(input);
  });
});

describe('complete', () => {
  it('removes the active job and clears activeId so the next can start', () => {
    const input: QueueState = { queue: [makeJob('1'), makeJob('2')], activeId: '1' };
    const next = complete(input, '1');
    expect(next.queue.map((j) => j.jobId)).toEqual(['2']);
    expect(next.activeId).toBeNull();
  });

  it('removes a non-active job without touching activeId', () => {
    const input: QueueState = { queue: [makeJob('1'), makeJob('2')], activeId: '1' };
    const next = complete(input, '2');
    expect(next.queue.map((j) => j.jobId)).toEqual(['1']);
    expect(next.activeId).toBe('1');
  });

  it('is a no-op removal for an unknown jobId but still returns new state', () => {
    const input: QueueState = { queue: [makeJob('1')], activeId: '1' };
    const next = complete(input, 'missing');
    expect(next.queue.map((j) => j.jobId)).toEqual(['1']);
    expect(next.activeId).toBe('1');
    expect(next).not.toBe(input);
  });

  it('does not mutate the input queue array', () => {
    const input: QueueState = { queue: [makeJob('1')], activeId: '1' };
    complete(input, '1');
    expect(input.queue).toHaveLength(1);
  });
});

describe('fail', () => {
  it('removes the active job and clears activeId (WAV retained by caller)', () => {
    const input: QueueState = { queue: [makeJob('1'), makeJob('2')], activeId: '1' };
    const next = fail(input, '1');
    expect(next.queue.map((j) => j.jobId)).toEqual(['2']);
    expect(next.activeId).toBeNull();
  });

  it('removes a non-active job without clearing activeId', () => {
    const input: QueueState = { queue: [makeJob('1'), makeJob('2')], activeId: '1' };
    const next = fail(input, '2');
    expect(next.queue.map((j) => j.jobId)).toEqual(['1']);
    expect(next.activeId).toBe('1');
  });

  it('is a no-op removal for an unknown jobId', () => {
    const input: QueueState = { queue: [makeJob('1')], activeId: '1' };
    const next = fail(input, 'missing');
    expect(next.queue.map((j) => j.jobId)).toEqual(['1']);
    expect(next.activeId).toBe('1');
  });
});

describe('defer', () => {
  it('clears a matching activeId but KEEPS the job in the queue (re-drainable)', () => {
    const a = makeJob('1');
    const b = makeJob('2');
    const input: QueueState = { queue: [a, b], activeId: '1' };
    const next = defer(input, '1');
    expect(next.queue).toEqual([a, b]); // job retained, still at the head
    expect(next.activeId).toBeNull();
  });

  it('leaves activeId untouched when it does not match', () => {
    const input: QueueState = { queue: [makeJob('1'), makeJob('2')], activeId: '1' };
    const next = defer(input, '2');
    expect(next.activeId).toBe('1');
    expect(next.queue.map((j) => j.jobId)).toEqual(['1', '2']);
  });
});

describe('hydrate', () => {
  it('keeps survivors whose WAV exists and drops those whose WAV is gone', () => {
    const s1 = makeJob('1');
    const s2 = makeJob('2');
    const gone = makeJob('3');
    const { state, dropped } = hydrate([s1, gone, s2], ['1', '2']);
    expect(state.queue).toEqual([s1, s2]);
    expect(state.activeId).toBeNull();
    expect(dropped).toEqual([gone]);
  });

  it('drops everything when no WAVs remain', () => {
    const { state, dropped } = hydrate([makeJob('1'), makeJob('2')], []);
    expect(state.queue).toEqual([]);
    expect(dropped.map((j) => j.jobId)).toEqual(['1', '2']);
  });

  it('keeps everything when all WAVs remain', () => {
    const jobs = [makeJob('1'), makeJob('2')];
    const { state, dropped } = hydrate(jobs, ['1', '2']);
    expect(state.queue).toEqual(jobs);
    expect(dropped).toEqual([]);
  });

  it('handles an empty persisted set', () => {
    const { state, dropped } = hydrate([], ['1']);
    expect(state).toEqual({ queue: [], activeId: null });
    expect(dropped).toEqual([]);
  });
});

describe('orphanWavJobIds', () => {
  it('returns WAV jobIds not present in the persisted set', () => {
    expect(orphanWavJobIds(['1', '2', '3'], ['2'])).toEqual(['1', '3']);
  });

  it('returns nothing when every WAV is persisted', () => {
    expect(orphanWavJobIds(['1', '2'], ['1', '2', '3'])).toEqual([]);
  });

  it('returns all WAV jobIds when the persisted set is empty', () => {
    expect(orphanWavJobIds(['1', '2'], [])).toEqual(['1', '2']);
  });

  it('returns nothing when there are no WAVs on disk', () => {
    expect(orphanWavJobIds([], ['1'])).toEqual([]);
  });
});

describe('storageObjectKey', () => {
  it('combines jobId and createdAt with a hyphen', () => {
    expect(storageObjectKey(makeJob('1'))).toBe('1-1000');
  });

  it('produces DISTINCT keys for the SAME jobId recurring across app restarts', () => {
    // transcriptionSeq resets to 0 on a relaunch when the durable queue is
    // empty, so nextJobId() mints "1" again for an unrelated later take. The
    // two submissions must not collide in Storage even though jobId matches.
    const firstSessionTake = makeJob('1', { createdAt: 1_000 });
    const secondSessionTake = makeJob('1', { createdAt: 2_000 });
    expect(storageObjectKey(firstSessionTake)).not.toBe(storageObjectKey(secondSessionTake));
  });

  it('is deterministic for a RETRY of the same persisted job', () => {
    // A retry re-enqueues the exact same persisted TranscriptionJob object
    // (same jobId + same createdAt) — the derived key must be identical so
    // the re-upload upserts the SAME Storage object rather than orphaning
    // the first attempt's.
    const job = makeJob('7', { createdAt: 123456 });
    expect(storageObjectKey(job)).toBe(storageObjectKey({ ...job }));
  });

  it('accepts a minimal object carrying only jobId and createdAt', () => {
    expect(storageObjectKey({ jobId: '42', createdAt: 999 })).toBe('42-999');
  });
});

describe('isAlreadySubmitted', () => {
  // The branch that decides whether an entry gets submitted a SECOND time. It lives
  // here rather than inline in the drain because recording.ts is coverage-excluded,
  // which would have left the one decision in this feature that nothing could test.
  it('is false for a job that has never reached the submit RPC', () => {
    expect(isAlreadySubmitted({})).toBe(false);
    expect(isAlreadySubmitted({ submittedEntryId: undefined })).toBe(false);
  });

  it('is true once a real entry id has been stamped on the job', () => {
    expect(isAlreadySubmitted({ submittedEntryId: 'entry-123' })).toBe(true);
  });

  // submittedEntryId round-trips through AsyncStorage and readPersistedJobs does no
  // field validation, so '' is representable. Treating it as submitted would skip the
  // submit for a take that was never saved — the take would be silently discarded.
  it('rejects an empty string rather than treating it as submitted', () => {
    expect(isAlreadySubmitted({ submittedEntryId: '' })).toBe(false);
  });
});
