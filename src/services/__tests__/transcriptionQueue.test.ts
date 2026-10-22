import { fromPostgrestError } from '../../utils/errors';
import {
  TranscriptionJob,
  QueueState,
  initialQueueState,
  enqueue,
  startNext,
  complete,
  fail,
  defer,
  queueAfterPersistAdd,
  storageObjectKey,
  isAlreadySubmitted,
  liveConsentWaitingIds,
  park,
  patchJobInSnapshots,
  pruneConsentWaiting,
  resumeCandidates,
  resumeCardCandidates,
  strandedCardCandidates,
  revertJobPatch,
  subjectForJob,
  shouldRecoverMergedSubject,
} from '../transcriptionQueue';
import {
  pendingTakeCountForOwner,
  isDrainableBy,
  hasTakeOwner,
  jobOwnershipAction,
  adoptOwnerlessJobs,
  restampMergedJobs,
  restampMergedSnapshots,
} from '../transcriptionQueueOwnership';
import {
  hydrate,
  withCurrentWavPaths,
  orphanWavJobIds,
  pendingTakesKnowable,
  planOrphanWavDeletions,
  planStartupPersistedRewrite,
  resolvedPendingTakeCount,
  shouldDeleteOrphanWavs,
  shouldPurgeJobsMissingWav,
  survivorJobIdsForOrphanCleanup,
} from '../transcriptionQueueStartup';
import {
  discardJobArtifacts,
  discardRestoredCardMessage,
  DISCARD_STOPPED_MESSAGE,
  DISCARD_UNFINISHED_MESSAGE,
  isQueued,
  planRetry,
} from '../transcriptionDiscard';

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

describe('withCurrentWavPaths', () => {
  // GOO-353: iOS changes the Documents container UUID on reinstall, so a persisted
  // absolute wavUri outlives the directory it names. The filename is a pure
  // function of the jobId, so the current path is always recoverable.
  const currentPath = (jobId: string) => `file:///NEW-CONTAINER/whisper/recording-${jobId}.wav`;

  it('rewrites a path left behind by a previous install', () => {
    const stale = makeJob('1', { wavUri: 'file:///OLD-CONTAINER/whisper/recording-1.wav' });
    const [fixed] = withCurrentWavPaths([stale], currentPath);
    expect(fixed.wavUri).toBe('file:///NEW-CONTAINER/whisper/recording-1.wav');
  });

  it('carries every other field through untouched', () => {
    const stale = makeJob('7', {
      wavUri: 'file:///OLD/recording-7.wav',
      submittedEntryId: 'entry-7',
      uid: 'user-7',
      promptId: 'prompt-7',
    });
    const [fixed] = withCurrentWavPaths([stale], currentPath);
    expect(fixed).toEqual({ ...stale, wavUri: currentPath('7') });
  });

  it('never mutates the array it is given', () => {
    const stale = makeJob('1', { wavUri: 'file:///OLD/recording-1.wav' });
    const input = [stale];
    withCurrentWavPaths(input, currentPath);
    expect(input[0].wavUri).toBe('file:///OLD/recording-1.wav');
  });

  it('returns the SAME reference when every path is already current', () => {
    // A no-op read must not churn a fresh array on every hydrate.
    const jobs = [makeJob('1', { wavUri: currentPath('1') })];
    expect(withCurrentWavPaths(jobs, currentPath)).toBe(jobs);
  });

  it('rewrites the whole set when only one path is stale', () => {
    const fresh = makeJob('1', { wavUri: currentPath('1') });
    const stale = makeJob('2', { wavUri: 'file:///OLD/recording-2.wav' });
    const out = withCurrentWavPaths([fresh, stale], currentPath);
    expect(out.map((j) => j.wavUri)).toEqual([currentPath('1'), currentPath('2')]);
  });

  it('is a no-op on an empty set', () => {
    const empty: TranscriptionJob[] = [];
    expect(withCurrentWavPaths(empty, currentPath)).toBe(empty);
  });

  it('makes a rehydrated job survive hydrate AND point at a readable file', () => {
    // The exact GOO-353 sequence: the WAV is on disk under the current container
    // (so hydrate keeps the job), but the persisted path names the old one.
    const stale = makeJob('1', { wavUri: 'file:///OLD-CONTAINER/whisper/recording-1.wav' });
    const { state, dropped } = hydrate(withCurrentWavPaths([stale], currentPath), ['1']);
    expect(dropped).toEqual([]);
    expect(state.queue[0].wavUri).toBe(currentPath('1'));
  });
});

describe('shouldDeleteOrphanWavs', () => {
  it('allows orphan cleanup when the durable queue and WAV listing were read successfully', () => {
    expect(shouldDeleteOrphanWavs(false, false)).toBe(true);
  });

  it('blocks orphan cleanup when the durable queue could not be read', () => {
    expect(shouldDeleteOrphanWavs(true, false)).toBe(false);
  });

  it('blocks orphan cleanup when the WAV directory could not be listed', () => {
    expect(shouldDeleteOrphanWavs(false, true)).toBe(false);
  });
});

describe('shouldPurgeJobsMissingWav', () => {
  it('allows purging jobs whose WAV is gone when listing succeeded', () => {
    expect(shouldPurgeJobsMissingWav(false)).toBe(true);
  });

  it('blocks purging when listing failed (empty listing is not proof of absence)', () => {
    expect(shouldPurgeJobsMissingWav(true)).toBe(false);
  });
});

describe('survivorJobIdsForOrphanCleanup', () => {
  it('uses hydrated survivors when listing succeeded', () => {
    expect(survivorJobIdsForOrphanCleanup(['1'], ['1', '2'], false)).toEqual(['1']);
  });

  it('falls back to persisted job ids when listing failed', () => {
    expect(survivorJobIdsForOrphanCleanup([], ['1', '2'], true)).toEqual(['1', '2']);
  });
});

describe('pendingTakesKnowable', () => {
  it('is true only when the queue read, the WAV listing and the merge list all succeeded', () => {
    expect(pendingTakesKnowable(false, false, false)).toBe(true);
    expect(pendingTakesKnowable(true, false, false)).toBe(false);
    expect(pendingTakesKnowable(false, true, false)).toBe(false);
    // An unreadable merge list reads as "no merges happened", which makes a proven-merged take
    // look foreign and drops it from the count. Unknown, not zero.
    expect(pendingTakesKnowable(false, false, true)).toBe(false);
  });
});

describe('planStartupPersistedRewrite', () => {
  it('rewrites when listing succeeded and hydrate dropped jobs', () => {
    expect(planStartupPersistedRewrite(false, 3, 1)).toBe('rewrite');
  });

  it('skips when survivor count already matches persisted count', () => {
    expect(planStartupPersistedRewrite(false, 2, 2)).toBe('skip');
  });

  it('skips when listing failed — empty survivor set is not proof of absence', () => {
    expect(planStartupPersistedRewrite(true, 3, 0)).toBe('skip');
  });
});

describe('planOrphanWavDeletions', () => {
  it('returns orphan ids only when both reads succeeded', () => {
    expect(
      planOrphanWavDeletions(['1', '2', '3'], ['2'], ['2'], false, false),
    ).toEqual(['1', '3']);
  });

  it('returns nothing when the durable queue could not be read', () => {
    expect(
      planOrphanWavDeletions(['1', '2'], [], ['1'], true, false),
    ).toEqual([]);
  });

  it('returns nothing when WAV listing failed', () => {
    expect(
      planOrphanWavDeletions(['1', '2'], [], ['1', '2'], false, true),
    ).toEqual([]);
  });

  it('returns nothing when WAV listing failed even if persisted ids exist', () => {
    expect(
      planOrphanWavDeletions(['1', '2'], [], ['1'], false, true),
    ).toEqual([]);
  });
});

describe('resolvedPendingTakeCount', () => {
  it('returns the persisted count when startup evidence is complete', () => {
    expect(resolvedPendingTakeCount(2, false, false, false)).toBe(2);
    expect(resolvedPendingTakeCount(0, false, false, false)).toBe(0);
  });

  it('returns null when the durable queue could not be read', () => {
    expect(resolvedPendingTakeCount(0, true, false, false)).toBeNull();
  });

  it('returns null when WAV listing failed', () => {
    expect(resolvedPendingTakeCount(3, false, true, false)).toBeNull();
  });

  // The count filters by owner through the merged-owner list, so a list that could not be read
  // makes the filter itself untrustworthy: a proven-merged take reads as another account's and
  // the answer comes back 0, which is exactly the answer that waves the sign-in through.
  it('returns null when the merged-owner list could not be read', () => {
    expect(resolvedPendingTakeCount(0, false, false, true)).toBeNull();
  });
});

describe('pendingTakeCountForOwner (GOO-591)', () => {
  const jobs = [
    makeJob('1', { uid: 'current' }),
    makeJob('2', { uid: 'foreign' }),
    makeJob('3', { uid: 'merged-source' }),
    makeJob('4', { uid: null }),
  ];

  it('counts only current and proven-merged owners', () => {
    expect(pendingTakeCountForOwner(jobs, 'current', [{ from: 'merged-source', to: 'current' }])).toBe(3);
  });

  // Every job in the durable set, not the three an owner filter would keep: with no active
  // account there is no owner to filter by, so nothing here is provably someone else's.
  it('fails conservatively without a current account', () => {
    expect(pendingTakeCountForOwner(jobs, null, [])).toBe(4);
  });

  // Jobs persisted before the `uid` field carry no owner at all, and adoptOwnerlessJobs treats
  // an empty stamp the same way. Counting only an exact null let a sign-in skip the merge guard
  // and then adopt those very takes into the account it had just switched to.
  it('counts an ownerless take however its missing uid is spelled', () => {
    const unowned = [
      makeJob('1', { uid: 'current' }),
      makeJob('2'),
      makeJob('3', { uid: undefined }),
      makeJob('4', { uid: '' }),
      makeJob('5', { uid: null }),
    ];

    expect(pendingTakeCountForOwner(unowned, 'current', [])).toBe(5);
  });
});

describe('hasTakeOwner', () => {
  // The one spelling of the ownerless question, shared by the count, the drain gate and the
  // adoption migration so a take cannot be ownerless for one rule and foreign to another.
  it('is true only for a non-empty uid string', () => {
    expect(hasTakeOwner('alice')).toBe(true);
    expect(hasTakeOwner('')).toBe(false);
    expect(hasTakeOwner(null)).toBe(false);
    expect(hasTakeOwner(undefined)).toBe(false);
  });
});

describe('queueAfterPersistAdd', () => {
  const job = (jobId: string): TranscriptionJob => ({
    jobId,
    wavUri: `f-${jobId}.wav`,
    durationSec: 1,
    promptId: null,
    createdAt: 1,
    uid: 'alice',
  });

  it('keeps the job enqueued when persistence succeeds', () => {
    const state = initialQueueState();
    const out = queueAfterPersistAdd(state, job('1'), true);
    expect(out.queue.map((j) => j.jobId)).toEqual(['1']);
    expect(out.activeId).toBeNull();
  });

  it('rolls back the enqueue when persistence fails', () => {
    const state = initialQueueState();
    const out = queueAfterPersistAdd(state, job('1'), false);
    expect(out.queue).toEqual([]);
    expect(out.activeId).toBeNull();
  });

  it('does not mutate its input', () => {
    const state = initialQueueState();
    queueAfterPersistAdd(state, job('1'), false);
    expect(state.queue).toEqual([]);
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


describe('isDrainableBy', () => {
  // The privacy rule this PR exists for: the durable queue is one AsyncStorage record
  // shared by every session on the device, so a take recorded before a sign-out must
  // never be admitted under whatever account is current when the worker next runs.
  it('drains a job only for the session that recorded it', () => {
    expect(isDrainableBy({ uid: 'alice' }, 'alice')).toBe(true);
    expect(isDrainableBy({ uid: 'alice' }, 'bob')).toBe(false);
  });

  // Signed out, or before bootstrap: there is no account to admit into, so nothing runs.
  it('drains nothing when there is no current session', () => {
    expect(isDrainableBy({ uid: 'alice' }, null)).toBe(false);
    expect(isDrainableBy({ uid: 'alice' }, '')).toBe(false);
  });

  // An unowned job is NOT silently adopted here. Ownership is assigned once, at hydrate,
  // by adoptOwnerlessJobs — keeping this a pure question about a stamped job rather than
  // a second place where a missing owner quietly becomes the current one.
  it('refuses a job with no owner rather than assuming the current session', () => {
    expect(isDrainableBy({}, 'alice')).toBe(false);
    expect(isDrainableBy({ uid: undefined }, 'alice')).toBe(false);
    expect(isDrainableBy({ uid: null }, 'alice')).toBe(false);
    expect(isDrainableBy({ uid: '' }, 'alice')).toBe(false);
  });
});

describe('jobOwnershipAction', () => {
  it('defers when there is no active session', () => {
    expect(jobOwnershipAction('alice', null)).toBe('defer');
  });

  it('parks when the job belongs to another account', () => {
    expect(jobOwnershipAction('alice', 'bob')).toBe('park');
  });

  it('proceeds when the job belongs to the active account', () => {
    expect(jobOwnershipAction('alice', 'alice')).toBe('proceed');
  });
});

describe('adoptOwnerlessJobs', () => {
  const owned = (jobId: string, uid: string): TranscriptionJob => ({
    jobId, wavUri: `f-${jobId}.wav`, durationSec: 1, promptId: null, createdAt: 1, uid,
  });
  const ownerless = (jobId: string): TranscriptionJob => ({
    jobId, wavUri: `f-${jobId}.wav`, durationSec: 1, promptId: null, createdAt: 1,
  });

  // Jobs persisted before `uid` existed would otherwise be permanently undrainable —
  // stranding the failed takes the app explicitly holds for Retry.
  it('adopts jobs persisted before the field existed', () => {
    const out = adoptOwnerlessJobs([ownerless('1')], 'alice');
    expect(out[0].uid).toBe('alice');
    expect(isDrainableBy(out[0], 'alice')).toBe(true);
  });

  // Adoption must never re-home a take that already has an owner — that would be the
  // exact leak, performed by the migration itself.
  it('never reassigns a job that already has an owner', () => {
    const out = adoptOwnerlessJobs([owned('1', 'bob'), ownerless('2')], 'alice');
    expect(out[0].uid).toBe('bob');
    expect(out[1].uid).toBe('alice');
  });

  it('adopts nothing when there is no current session', () => {
    const jobs = [ownerless('1')];
    expect(adoptOwnerlessJobs(jobs, null)).toBe(jobs);
  });

  // Identity is the signal recording.ts uses to decide whether to write persistence back,
  // so a no-op hydrate must not trigger a disk write on every launch.
  it('returns the same array when nothing needs adopting', () => {
    const jobs = [owned('1', 'alice')];
    expect(adoptOwnerlessJobs(jobs, 'alice')).toBe(jobs);
  });

  it('does not mutate its input', () => {
    const jobs = [ownerless('1')];
    adoptOwnerlessJobs(jobs, 'alice');
    expect(jobs[0].uid).toBeUndefined();
  });
});

describe('patchJobInSnapshots', () => {
  const job = (jobId: string, overrides: Partial<TranscriptionJob> = {}): TranscriptionJob => ({
    jobId,
    wavUri: `f-${jobId}.wav`,
    durationSec: 1,
    promptId: null,
    createdAt: 1,
    uid: 'alice',
    ...overrides,
  });

  it('stamps submittedEntryId on the matching job in both snapshots', () => {
    const queue: QueueState = { queue: [job('1'), job('2')], activeId: '1' };
    const persisted = [job('1'), job('2')];

    const out = patchJobInSnapshots(queue, persisted, '1', { submittedEntryId: 'entry-9' });

    expect(out.persisted[0].submittedEntryId).toBe('entry-9');
    expect(out.persisted[1].submittedEntryId).toBeUndefined();
    expect(out.queue.queue[0].submittedEntryId).toBe('entry-9');
    expect(out.queue.queue[1].submittedEntryId).toBeUndefined();
  });

  it('stamps networkAttempts on the matching job in both snapshots', () => {
    const queue: QueueState = { queue: [job('3')], activeId: null };
    const persisted = [job('3')];

    const out = patchJobInSnapshots(queue, persisted, '3', { networkAttempts: 2 });

    expect(out.persisted[0].networkAttempts).toBe(2);
    expect(out.queue.queue[0].networkAttempts).toBe(2);
  });

  it('does not mutate its inputs', () => {
    const queue: QueueState = { queue: [job('1')], activeId: null };
    const persisted = [job('1')];
    const queueBefore = queue.queue[0];
    const persistedBefore = persisted[0];

    patchJobInSnapshots(queue, persisted, '1', { submittedEntryId: 'entry-1' });

    expect(queue.queue[0]).toBe(queueBefore);
    expect(persisted[0]).toBe(persistedBefore);
  });
});

describe('revertJobPatch', () => {
  const job = (jobId: string, overrides: Partial<TranscriptionJob> = {}): TranscriptionJob => ({
    jobId, wavUri: `f-${jobId}.wav`, durationSec: 1, promptId: null, createdAt: 1, uid: 'alice', ...overrides,
  });

  it('puts the patched job back as it was before the patch', () => {
    const before: QueueState = { queue: [job('1'), job('2')], activeId: '1' };
    const patched = patchJobInSnapshots(before, [], '1', { networkAttempts: 1 }).queue;

    const out = revertJobPatch(patched, before, '1');

    expect(out).toEqual(before);
    expect(out.queue[0]).toBe(before.queue[0]);
  });

  // A discard confirmed during the failed write takes its job out of the queue. Restoring the
  // whole snapshot put it back, and the worker then deferred and drained a deleted take.
  it('does not restore a job taken out of the queue during the write', () => {
    const before: QueueState = { queue: [job('1'), job('2')], activeId: '1' };
    const patched = patchJobInSnapshots(before, [], '1', { networkAttempts: 1 }).queue;
    const discardedDuringWrite = fail(fail(patched, '1'), '2');

    expect(revertJobPatch(discardedDuringWrite, before, '1')).toEqual({ queue: [], activeId: null });
  });

  it('keeps a job added and the active id set during the write', () => {
    const before: QueueState = { queue: [job('1')], activeId: '1' };
    const patched = patchJobInSnapshots(before, [], '1', { networkAttempts: 1 }).queue;
    const changedDuringWrite = defer(enqueue(patched, job('3')), '1');

    expect(revertJobPatch(changedDuringWrite, before, '1')).toEqual({ queue: [job('1'), job('3')], activeId: null });
  });

  // Retry's budget reset patches a failed take, which is not in the runtime queue.
  it('changes nothing when the job was not in the queue before the patch', () => {
    const before: QueueState = { queue: [job('2')], activeId: null };
    const current: QueueState = { queue: [job('2'), job('1', { networkAttempts: 0 })], activeId: null };

    expect(revertJobPatch(current, before, '1')).toBe(current);
  });

  it('does not mutate its inputs', () => {
    const before: QueueState = { queue: [job('1')], activeId: '1' };
    const current: QueueState = { queue: [job('1', { networkAttempts: 1 })], activeId: '1' };
    const currentJob = current.queue[0];

    revertJobPatch(current, before, '1');

    expect(current.queue[0]).toBe(currentJob);
    expect(current.queue[0].networkAttempts).toBe(1);
  });
});

describe('park', () => {
  const job = (jobId: string): TranscriptionJob => ({
    jobId, wavUri: `f-${jobId}.wav`, durationSec: 1, promptId: null, createdAt: 1, uid: 'bob',
  });

  // Without removing the foreign job from the RUNTIME queue, the drain meets it at the
  // head, declines it, and loops on it forever.
  it('removes the job from the runtime queue so the drain can move past it', () => {
    const state: QueueState = { queue: [job('1'), job('2')], activeId: '1' };
    const out = park(state, '1');
    expect(out.queue.map((j) => j.jobId)).toEqual(['2']);
    expect(out.activeId).toBeNull();
  });

  it('leaves an unrelated activeId alone', () => {
    const state: QueueState = { queue: [job('1'), job('2')], activeId: '2' };
    expect(park(state, '1').activeId).toBe('2');
  });

  it('does not mutate its input', () => {
    const state: QueueState = { queue: [job('1')], activeId: '1' };
    park(state, '1');
    expect(state.queue).toHaveLength(1);
    expect(state.activeId).toBe('1');
  });
});

describe('subjectForJob (GOO-375)', () => {
  it('returns the subject a reflection was recorded against', () => {
    expect(subjectForJob({ subject: { kind: 'part', id: 'p1' } })).toEqual({ kind: 'part', id: 'p1' });
  });

  // The case that actually happens in the field: a job enqueued by a build that predates
  // this field is read back from AsyncStorage with no `subject` key at all. It must submit
  // as a free take, not crash and not send `undefined` to the RPC.
  it('reads a job persisted before the field existed as no subject', () => {
    expect(subjectForJob({})).toBeNull();
  });

  it('collapses a stored null to the same null, so callers need not tell them apart', () => {
    expect(subjectForJob({ subject: null })).toBeNull();
  });
});

describe('enqueue carries the subject (GOO-375)', () => {
  const base = { jobId: '1', wavUri: 'file:///a.wav', durationSec: 3, promptId: null, createdAt: 10 };

  it('round-trips a subject through the queue unchanged', () => {
    const job = { ...base, subject: { kind: 'mention' as const, id: 'm1' } };
    const state = enqueue(initialQueueState(), job);
    expect(subjectForJob(state.queue[0])).toEqual({ kind: 'mention', id: 'm1' });
  });

  it('leaves a free take with no subject', () => {
    const state = enqueue(initialQueueState(), base);
    expect(subjectForJob(state.queue[0])).toBeNull();
  });
});

describe('restampMergedJobs (GOO-526)', () => {
  const aToB = { from: 'anon-a', to: 'perm-b' };

  it('returns the same array when no job is owned by a merged source', () => {
    const jobs = [makeJob('1', { uid: 'perm-b' }), makeJob('2', { uid: null }), makeJob('3')];

    expect(restampMergedJobs(jobs, [aToB])).toBe(jobs);
    expect(restampMergedJobs(jobs, [])).toBe(jobs);
  });

  it('re-owns only the source’s jobs, and changes nothing on them but the owner and where it came from (GOO-654)', () => {
    const source = makeJob('1', {
      uid: 'anon-a',
      networkAttempts: 2,
      submittedEntryId: 'entry-1',
      subject: { kind: 'part', id: 'p1' },
      promptId: 'prompt-1',
    });
    const other = makeJob('2', { uid: 'other-c' });
    const ownerless = makeJob('3', { uid: null });
    const unstamped = makeJob('4');

    const next = restampMergedJobs([source, other, ownerless, unstamped], [aToB]);

    expect(next).toStrictEqual([{ ...source, uid: 'perm-b', mergedFrom: 'anon-a' }, other, ownerless, unstamped]);
    expect(next[1]).toBe(other);
    expect(next[2]).toBe(ownerless);
    expect(next[3]).toBe(unstamped);
  });

  it('is idempotent', () => {
    const once = restampMergedJobs([makeJob('1', { uid: 'anon-a' })], [aToB]);

    expect(restampMergedJobs(once, [aToB])).toBe(once);
  });

  it('does not mutate its input', () => {
    const jobs = [makeJob('1', { uid: 'anon-a' })];
    restampMergedJobs(jobs, [aToB]);

    expect(jobs[0].uid).toBe('anon-a');
  });
});

describe('restampMergedSnapshots (GOO-526)', () => {
  const aToB = { from: 'anon-a', to: 'perm-b' };

  it('re-owns the job in the runtime queue and the durable set together, leaving activeId', () => {
    const job = makeJob('1', { uid: 'anon-a' });
    const queue: QueueState = { queue: [job], activeId: '1' };

    const next = restampMergedSnapshots(queue, [job], [aToB]);

    expect(next.changed).toBe(true);
    expect(next.persisted).toStrictEqual([{ ...job, uid: 'perm-b', mergedFrom: 'anon-a' }]);
    expect(next.queue).toStrictEqual({ queue: [{ ...job, uid: 'perm-b', mergedFrom: 'anon-a' }], activeId: '1' });
  });

  it('re-owns a job that only the runtime queue holds', () => {
    // A take deferred offline keeps its runtime copy; a later resume would otherwise skip it.
    const job = makeJob('1', { uid: 'anon-a' });
    const persisted: TranscriptionJob[] = [];

    const next = restampMergedSnapshots({ queue: [job], activeId: null }, persisted, [aToB]);

    expect(next.changed).toBe(true);
    expect(next.persisted).toBe(persisted);
    expect(next.queue.queue).toStrictEqual([{ ...job, uid: 'perm-b', mergedFrom: 'anon-a' }]);
  });

  it('keeps the runtime queue itself when only the durable set holds the job', () => {
    const queue = initialQueueState();
    const job = makeJob('1', { uid: 'anon-a' });

    const next = restampMergedSnapshots(queue, [job], [aToB]);

    expect(next.changed).toBe(true);
    expect(next.queue).toBe(queue);
  });

  it('keeps both identities, unchanged, when nothing matches', () => {
    const job = makeJob('1', { uid: 'perm-b' });
    const queue: QueueState = { queue: [job], activeId: null };
    const persisted = [job];

    const next = restampMergedSnapshots(queue, persisted, [aToB]);

    expect(next).toStrictEqual({ queue, persisted, changed: false });
    expect(next.queue).toBe(queue);
    expect(next.persisted).toBe(persisted);
  });

  it('keeps the re-owned copy when a stale copy of the same job is enqueued after it', () => {
    // A resume that read the job before the re-stamp must not put the source's owner back.
    const stale = makeJob('1', { uid: 'anon-a' });
    const next = restampMergedSnapshots({ queue: [stale], activeId: null }, [stale], [aToB]);

    const requeued = enqueue(next.queue, stale);

    expect(requeued.queue).toHaveLength(1);
    expect(requeued.queue[0].uid).toBe('perm-b');
  });
});

describe('resumeCandidates and resumeCardCandidates (GOO-526)', () => {
  const mine1 = makeJob('1', { uid: 'perm-b' });
  const foreign = makeJob('2', { uid: 'other-c' });
  const mine3 = makeJob('3', { uid: 'perm-b' });
  const ownerless = makeJob('4', { uid: null });
  const mine5 = makeJob('5', { uid: 'perm-b' });
  const persisted = [mine1, foreign, mine3, ownerless, mine5];

  it('offers this account’s takes in order, and nobody else’s', () => {
    expect(resumeCandidates(persisted, 'perm-b', new Map(), null)).toStrictEqual([mine1, mine3, mine5]);
  });

  it('leaves out a take being discarded', () => {
    expect(resumeCandidates(persisted, 'perm-b', new Map([['3', Promise.resolve()]]), null)).toStrictEqual(
      [mine1, mine5],
    );
  });

  it('leaves out the job the worker holds', () => {
    // Between the worker's complete() and its persisted removal the job is still on disk; queueing it
    // again would transcribe it twice.
    expect(resumeCandidates(persisted, 'perm-b', new Map(), '3')).toStrictEqual([mine1, mine5]);
  });

  it('leaves out nothing more when the worker holds nothing, or holds another account’s job', () => {
    expect(resumeCandidates(persisted, 'perm-b', new Map(), '2')).toStrictEqual([mine1, mine3, mine5]);
  });

  it('offers nothing when no account is named', () => {
    expect(resumeCandidates(persisted, '', new Map(), null)).toStrictEqual([]);
  });

  it('still offers a card for the job the worker holds', () => {
    // The take is being worked on right now, and the provider clears every card on the uid change
    // a merge causes. Skipping its card there would leave it invisible until the worker let go.
    expect(resumeCardCandidates(persisted, 'perm-b', new Map())).toStrictEqual([mine1, mine3, mine5]);
  });

  it('offers no card for a take being discarded', () => {
    expect(resumeCardCandidates(persisted, 'perm-b', new Map([['3', Promise.resolve()]]))).toStrictEqual(
      [mine1, mine5],
    );
  });

  it('offers no cards when no account is named', () => {
    expect(resumeCardCandidates(persisted, '', new Map())).toStrictEqual([]);
  });
});

describe('strandedCardCandidates (GOO-591)', () => {
  it('surfaces foreign takes for discard, but omits current and discarding takes', () => {
    const jobs = [makeJob('1', { uid: 'current' }), makeJob('2', { uid: 'foreign' }), makeJob('3', { uid: null })];
    expect(strandedCardCandidates(jobs, 'current', new Map([['3', Promise.resolve()]]))).toStrictEqual([jobs[1]]);
  });
});

describe('liveConsentWaitingIds (GOO-676)', () => {
  const mineA = makeJob('1', { uid: 'perm-b' });
  const mineB = makeJob('2', { uid: 'perm-b' });
  const foreign = makeJob('3', { uid: 'other-c' });
  const persisted = [mineA, mineB, foreign];

  it('counts a waiting take that is still persisted and owned by the active account', () => {
    expect(liveConsentWaitingIds(new Set(['1']), persisted, 'perm-b')).toStrictEqual(['1']);
  });

  it('counts two waiting takes for the active account', () => {
    expect(liveConsentWaitingIds(new Set(['1', '2']), persisted, 'perm-b')).toStrictEqual(['1', '2']);
  });

  it('drops an id no longer in the durable set (discarded, completed, or purged)', () => {
    expect(liveConsentWaitingIds(new Set(['1', 'gone']), persisted, 'perm-b')).toStrictEqual(['1']);
  });

  it('drops an id owned by a different account than the active one', () => {
    expect(liveConsentWaitingIds(new Set(['3']), persisted, 'perm-b')).toStrictEqual([]);
  });

  it('drops every id when no account is active', () => {
    expect(liveConsentWaitingIds(new Set(['1', '2']), persisted, null)).toStrictEqual([]);
  });

  it('is empty for an empty waiting set', () => {
    expect(liveConsentWaitingIds(new Set(), persisted, 'perm-b')).toStrictEqual([]);
  });
});

describe('pruneConsentWaiting (GOO-676)', () => {
  it('removes the id when present', () => {
    const before = new Set(['1', '2']);
    const after = pruneConsentWaiting(before, '1');
    expect([...after]).toStrictEqual(['2']);
  });

  it('returns the same set instance when the id is absent', () => {
    const before = new Set(['1', '2']);
    expect(pruneConsentWaiting(before, '3')).toBe(before);
  });

  it('leaves an empty set empty', () => {
    const before = new Set<string>();
    expect(pruneConsentWaiting(before, '1')).toBe(before);
  });
});

describe('planRetry', () => {
  const persisted = [makeJob('7', { networkAttempts: 3 })];

  it('retries the durable job when nothing is discarding it', () => {
    expect(planRetry('7', persisted, new Set())).toEqual({ outcome: 'retrying', job: persisted[0] });
  });

  it('reports a take with no durable record as missing', () => {
    expect(planRetry('9', persisted, new Set(['7']))).toEqual({ outcome: 'missing' });
  });

  // The Copilot finding on PR #382: a Retry that passed the card's preflight awaits its budget
  // reset, a discard is confirmed meanwhile, and the Retry then re-enqueued the take the discard
  // was deleting. The record is still there at that point, so its presence cannot decide.
  it('yields to a discard that holds the take, even while its record still exists', () => {
    expect(planRetry('7', persisted, new Set(['7']))).toEqual({ outcome: 'discarding' });
  });

  // Not 'missing': the caller clears the card on a miss, and the discard may still fail and need it.
  it('still yields once the discard has dropped the record but not settled', () => {
    expect(planRetry('7', [], new Set(['7']))).toEqual({ outcome: 'discarding' });
  });
});

describe('isQueued', () => {
  it('is true for a waiting job and for the active one, which stays at the head', () => {
    const waiting = enqueue(enqueue(initialQueueState(), makeJob('1')), makeJob('2'));
    const running = startNext(waiting).state;
    expect(isQueued(waiting, '2')).toBe(true);
    expect(isQueued(running, '1')).toBe(true);
  });

  it('is false for a job the runtime queue does not hold', () => {
    expect(isQueued(fail(enqueue(initialQueueState(), makeJob('1')), '1'), '1')).toBe(false);
  });
});

describe('discardRestoredCardMessage', () => {
  // A queued take's card says it is transcribing or waiting for a connection, with no controls.
  // The discard takes it out of the queue, so if the discard then fails nothing would ever move
  // that card again: it must go back to failed, where Retry and Discard are. What the card says
  // depends on how far the discard got: after 'record-kept' the WAV is gone, so a Retry would
  // only fail on the missing file, and the card says to discard again instead.
  it.each([
    ['audio-kept', true, DISCARD_STOPPED_MESSAGE],
    ['record-kept', true, DISCARD_UNFINISHED_MESSAGE],
    ['discarded', true, null],
    ['audio-kept', false, null],
    ['record-kept', false, null],
  ] as const)('outcome %s, queued %s -> %s', (outcome, queued, message) => {
    expect(discardRestoredCardMessage(outcome, queued)).toBe(message);
  });

  it('never offers Retry on a take whose audio is already gone', () => {
    expect(DISCARD_UNFINISHED_MESSAGE).not.toMatch(/Retry/);
    expect(DISCARD_STOPPED_MESSAGE).toMatch(/Retry/);
  });
});

describe('discardJobArtifacts', () => {
  /** Records the I/O in the order it ran, each step resolving its given outcome. */
  function deps(audioDeleted: boolean, recordRemoved: boolean) {
    const calls: string[] = [];
    return {
      calls,
      workerReleased: jest.fn(async (jobId: string) => {
        calls.push(`workerReleased:${jobId}`);
      }),
      deleteWav: jest.fn(async (wavUri: string) => {
        calls.push(`deleteWav:${wavUri}`);
        return audioDeleted;
      }),
      removeRecord: jest.fn(async (jobId: string) => {
        calls.push(`removeRecord:${jobId}`);
        return recordRemoved;
      }),
      wavPathForJob: jest.fn((jobId: string) => `file:///derived/recording-${jobId}.wav`),
    };
  }
  const persisted = [makeJob('7')];

  it("deletes the job's own WAV before dropping its durable record", async () => {
    const d = deps(true, true);
    await expect(discardJobArtifacts('7', persisted, d)).resolves.toBe('discarded');
    expect(d.calls).toEqual([
      'workerReleased:7',
      'deleteWav:file:///whisper/recording-7.wav',
      'removeRecord:7',
    ]);
    expect(d.wavPathForJob).not.toHaveBeenCalled();
  });

  it('derives the WAV path for a job with no durable record', async () => {
    const d = deps(true, true);
    await expect(discardJobArtifacts('9', persisted, d)).resolves.toBe('discarded');
    expect(d.calls).toEqual([
      'workerReleased:9',
      'deleteWav:file:///derived/recording-9.wav',
      'removeRecord:9',
    ]);
  });

  // The other Copilot finding on PR #382: a Retry had already handed the take to the worker, and
  // the discard deleted the WAV and record under it while it transcribed and submitted.
  it('touches nothing until the worker has let go of the job', async () => {
    const d = deps(true, true);
    let release: () => void = () => {};
    d.workerReleased.mockImplementationOnce((jobId: string) => {
      d.calls.push(`workerReleased:${jobId}`);
      return new Promise<void>((r) => { release = r; });
    });

    const discarded = discardJobArtifacts('7', persisted, d);
    await new Promise((r) => setImmediate(r));
    expect(d.calls).toEqual(['workerReleased:7']);

    release();
    await expect(discarded).resolves.toBe('discarded');
    expect(d.calls).toEqual([
      'workerReleased:7',
      'deleteWav:file:///whisper/recording-7.wav',
      'removeRecord:7',
    ]);
  });

  // The failure Copilot found on PR #382: with the record dropped first, a failed WAV delete
  // left a card whose Retry found no record and removed the card, stranding the audio.
  it('keeps the durable record when the WAV delete fails, so the take stays retryable', async () => {
    const d = deps(false, true);
    await expect(discardJobArtifacts('7', persisted, d)).resolves.toBe('audio-kept');
    expect(d.removeRecord).not.toHaveBeenCalled();
  });

  it('reports a record write that fails after the WAV is gone apart from a kept recording', async () => {
    const d = deps(true, false);
    await expect(discardJobArtifacts('7', persisted, d)).resolves.toBe('record-kept');
    expect(d.calls).toEqual([
      'workerReleased:7',
      'deleteWav:file:///whisper/recording-7.wav',
      'removeRecord:7',
    ]);
  });
});

describe('merged reflection recovery', () => {
  const merged: TranscriptionJob = { jobId: 'merged', uid: 'dest', mergedFrom: 'source', wavUri: 'take.wav', durationSec: 10, createdAt: 1, promptId: null, subject: { kind: 'part', id: 'folded' } };
  it.each(['part', 'mention'] as const)('accepts only explicit ownership rejections for a merged %s', kind => {
    for (const message of ['subject_not_owned', 'subject_not_owned_no_entry']) {
      expect(shouldRecoverMergedSubject({ ...merged, subject: { kind, id: 'folded' } }, new Error(message))).toBe(true);
      expect(shouldRecoverMergedSubject({ ...merged, subject: { kind, id: 'folded' } }, fromPostgrestError({ message, code: '42501', details: 'details', hint: 'hint' }))).toBe(true);
      // The vault's rendering of the same refusal (vaultClient answer()): its HTTP status as the code.
      expect(shouldRecoverMergedSubject({ ...merged, subject: { kind, id: 'folded' } }, fromPostgrestError({ message, code: '403' }))).toBe(true);
    }
  });
  it.each([
    { uid: null }, { uid: '' }, { mergedFrom: undefined }, { mergedFrom: '' }, { mergedFrom: 'dest' },
    { submittedEntryId: 'already-saved' }, { subject: null }, { subject: undefined },
    { subject: { kind: 'entry' as const, id: 'e' } }, { subject: { kind: 'insight' as const, id: 'i' } },
  ])('keeps the subject without eligible merge provenance: %j', patch => {
    expect(shouldRecoverMergedSubject({ ...merged, ...patch }, new Error('subject_not_owned'))).toBe(false);
  });
  it.each([null, 'subject_not_owned', {}, new Error('subject_not_owned [code=XX000]'), new Error('subject_not_owned [code=409]'), new Error('timeout [hint=subject_not_owned]'), new Error('subject_not_owned_extra'), new Error('timeout'), new Error('session_mismatch'), new Error('subject_kind_unknown_no_entry')])('does not infer recovery from %j', error => {
    expect(shouldRecoverMergedSubject(merged, error)).toBe(false);
  });
});
