import {
  QUEUE_GROUPS,
  buildActivityQueueItems,
  queueRowSub,
  hasAnyQueuedJobs,
  filterJobsByStatus,
} from '../activityQueueUtils';
import { PipelineJob } from '../../../data/pipeline';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';

function makeJob(overrides: Partial<PipelineJob>): PipelineJob {
  return {
    id: 'job-1',
    type: 'entry',
    title: 'Test Entry',
    state: 'queued',
    stageIndex: 0,
    stageKey: 'received',
    stageProgress: 0,
    subIndex: 0,
    ...overrides,
  };
}

function makePending(overrides: Partial<PendingTranscription>): PendingTranscription {
  return {
    jobId: 'take-1',
    durationSec: 30,
    promptId: null,
    createdAt: 1_000,
    status: 'transcribing',
    ...overrides,
  };
}

describe('buildActivityQueueItems', () => {
  it('merges pending takes and pipeline jobs newest-first', () => {
    const items = buildActivityQueueItems(
      [makeJob({ id: 'entry-new', startedAt: 3_000 }), makeJob({ id: 'entry-old', startedAt: 1_000 })],
      [makePending({ jobId: 'take-middle', createdAt: 2_000 })],
    );

    expect(items.map((item) => item.key)).toEqual([
      'job:entry-new',
      'pending:take-middle',
      'job:entry-old',
    ]);
  });

  it.each([
    ['transcribing', 'running'],
    ['offline', 'paused'],
    ['paused', 'paused'],
    ['failed', 'failed'],
    ['stranded', 'failed'],
  ] as const)('maps a %s take into the %s queue state', (status, state) => {
    const [item] = buildActivityQueueItems([], [makePending({ status })]);
    expect(item).toMatchObject({ kind: 'pending', state });
  });

  it('does not mutate either source array', () => {
    const jobs = [makeJob({ id: 'entry', startedAt: 1_000 })];
    const pending = [makePending({ jobId: 'take', createdAt: 2_000 })];
    buildActivityQueueItems(jobs, pending);
    expect(jobs.map((job) => job.id)).toEqual(['entry']);
    expect(pending.map((take) => take.jobId)).toEqual(['take']);
  });

  it('puts jobs without a start time behind dated work', () => {
    const dated = makeJob({ id: 'dated', startedAt: 1_000 });
    const undated = makeJob({ id: 'undated', startedAt: undefined });

    expect(buildActivityQueueItems([undated, dated], []).map((item) => item.key)).toEqual([
      'job:dated',
      'job:undated',
    ]);
    expect(buildActivityQueueItems([dated, undated], []).map((item) => item.key)).toEqual([
      'job:dated',
      'job:undated',
    ]);
  });

  it('filters pending takes with the same status rules as pipeline jobs', () => {
    const items = buildActivityQueueItems([], [
      makePending({ jobId: 'running', status: 'transcribing' }),
      makePending({ jobId: 'waiting', status: 'offline' }),
      makePending({ jobId: 'failed', status: 'failed' }),
    ]);

    expect(filterJobsByStatus(items, 'processing').map((item) => item.key)).toEqual([
      'pending:running',
      'pending:waiting',
    ]);
    expect(filterJobsByStatus(items, 'failed').map((item) => item.key)).toEqual(['pending:failed']);
    expect(filterJobsByStatus(items, 'complete')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// QUEUE_GROUPS
// ---------------------------------------------------------------------------

describe('QUEUE_GROUPS', () => {
  it('has 4 groups with distinct keys', () => {
    expect(QUEUE_GROUPS).toHaveLength(4);
    const keys = QUEUE_GROUPS.map((g) => g.key);
    expect(new Set(keys).size).toBe(4);
  });

  it('running group matches only running jobs', () => {
    const running = QUEUE_GROUPS.find((g) => g.key === 'running')!;
    expect(running.filter(makeJob({ state: 'running' }))).toBe(true);
    expect(running.filter(makeJob({ state: 'queued' }))).toBe(false);
    expect(running.filter(makeJob({ state: 'paused' }))).toBe(false);
    expect(running.filter(makeJob({ state: 'failed' }))).toBe(false);
    expect(running.filter(makeJob({ state: 'done' }))).toBe(false);
  });

  it('waiting group matches queued and paused jobs', () => {
    const waiting = QUEUE_GROUPS.find((g) => g.key === 'waiting')!;
    expect(waiting.filter(makeJob({ state: 'queued' }))).toBe(true);
    expect(waiting.filter(makeJob({ state: 'paused' }))).toBe(true);
    expect(waiting.filter(makeJob({ state: 'running' }))).toBe(false);
    expect(waiting.filter(makeJob({ state: 'failed' }))).toBe(false);
    expect(waiting.filter(makeJob({ state: 'done' }))).toBe(false);
  });

  it('failed group matches only failed jobs', () => {
    const failed = QUEUE_GROUPS.find((g) => g.key === 'failed')!;
    expect(failed.filter(makeJob({ state: 'failed' }))).toBe(true);
    expect(failed.filter(makeJob({ state: 'done' }))).toBe(false);
    expect(failed.filter(makeJob({ state: 'queued' }))).toBe(false);
  });

  it('done group matches done jobs finished today', () => {
    const done = QUEUE_GROUPS.find((g) => g.key === 'done')!;
    const now = Date.now();
    expect(done.filter(makeJob({ state: 'done', finishedAt: now }))).toBe(true);
    expect(done.filter(makeJob({ state: 'done', finishedAt: undefined }))).toBe(false);
    expect(done.filter(makeJob({ state: 'failed', finishedAt: now }))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// queueRowSub
// ---------------------------------------------------------------------------

describe('queueRowSub', () => {
  it('returns stage gentle text with ellipsis for running jobs', () => {
    const job = makeJob({ state: 'running', type: 'entry', stageIndex: 0 });
    const result = queueRowSub(job);
    expect(result).toMatch(/\.\.\.$/);
  });

  it('clamps stageIndex below 0', () => {
    const job = makeJob({ state: 'running', type: 'entry', stageIndex: -5 });
    const result = queueRowSub(job);
    expect(result).toMatch(/\.\.\.$/);
  });

  it('clamps stageIndex beyond stages length', () => {
    const job = makeJob({ state: 'running', type: 'entry', stageIndex: 9999 });
    const result = queueRowSub(job);
    expect(result).toMatch(/\.\.\.$/);
  });

  it('returns "In line" for queued jobs', () => {
    expect(queueRowSub(makeJob({ state: 'queued' }))).toBe('In line');
  });

  it('returns "Waiting for Wi-Fi" for paused jobs', () => {
    expect(queueRowSub(makeJob({ state: 'paused' }))).toBe('Waiting for Wi-Fi');
  });

  it('returns the job error for failed jobs with error', () => {
    expect(queueRowSub(makeJob({ state: 'failed', error: 'Network timeout' }))).toBe('Network timeout');
  });

  it('returns "Needs you" for failed jobs without error', () => {
    expect(queueRowSub(makeJob({ state: 'failed', error: undefined }))).toBe('Needs you');
  });

  it('returns "Complete" for done jobs', () => {
    expect(queueRowSub(makeJob({ state: 'done' }))).toBe('Complete');
  });
});

// ---------------------------------------------------------------------------
// hasAnyQueuedJobs
// ---------------------------------------------------------------------------

describe('hasAnyQueuedJobs', () => {
  it('returns false for empty array', () => {
    expect(hasAnyQueuedJobs([])).toBe(false);
  });

  it('returns true when at least one job matches a group', () => {
    expect(hasAnyQueuedJobs([makeJob({ state: 'running' })])).toBe(true);
  });

  it('returns true for failed jobs', () => {
    expect(hasAnyQueuedJobs([makeJob({ state: 'failed' })])).toBe(true);
  });

  it('returns true for paused jobs', () => {
    expect(hasAnyQueuedJobs([makeJob({ state: 'paused' })])).toBe(true);
  });

  it('returns true for done-today jobs', () => {
    const now = Date.now();
    expect(hasAnyQueuedJobs([makeJob({ state: 'done', finishedAt: now })])).toBe(true);
  });

  it('returns false when only done job has no finishedAt', () => {
    expect(hasAnyQueuedJobs([makeJob({ state: 'done', finishedAt: undefined })])).toBe(false);
  });

  it('returns false when only done job finished yesterday', () => {
    const yesterday = Date.now() - 24 * 60 * 60 * 1000;
    expect(hasAnyQueuedJobs([makeJob({ state: 'done', finishedAt: yesterday })])).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// filterJobsByStatus
// ---------------------------------------------------------------------------

describe('filterJobsByStatus', () => {
  const now = Date.now();
  const jobs: PipelineJob[] = [
    makeJob({ id: 'r', state: 'running' }),
    makeJob({ id: 'q', state: 'queued' }),
    makeJob({ id: 'p', state: 'paused' }),
    makeJob({ id: 'f', state: 'failed' }),
    makeJob({ id: 'd', state: 'done', finishedAt: now }),
  ];

  it('returns every job for "all"', () => {
    expect(filterJobsByStatus(jobs, 'all').map((j) => j.id)).toEqual(['r', 'q', 'p', 'f', 'd']);
  });

  it('treats running, queued and paused as "processing"', () => {
    expect(filterJobsByStatus(jobs, 'processing').map((j) => j.id)).toEqual(['r', 'q', 'p']);
  });

  it('maps "complete" to done-today jobs (matches the QueueList "Done today" group)', () => {
    expect(filterJobsByStatus(jobs, 'complete').map((j) => j.id)).toEqual(['d']);
  });

  it('excludes done jobs that QueueList would not render (no finishedAt / not today)', () => {
    const yesterday = now - 24 * 60 * 60 * 1000;
    const stale = [
      makeJob({ id: 'no-ts', state: 'done', finishedAt: undefined }),
      makeJob({ id: 'old', state: 'done', finishedAt: yesterday }),
    ];
    expect(filterJobsByStatus(stale, 'complete')).toHaveLength(0);
  });

  it('maps "failed" to failed jobs', () => {
    expect(filterJobsByStatus(jobs, 'failed').map((j) => j.id)).toEqual(['f']);
  });

  it('returns a new array, not the input reference', () => {
    expect(filterJobsByStatus(jobs, 'all')).not.toBe(jobs);
  });
});
