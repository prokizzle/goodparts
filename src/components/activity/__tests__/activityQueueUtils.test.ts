import { QUEUE_GROUPS, queueRowSub, hasAnyQueuedJobs } from '../activityQueueUtils';
import { PipelineJob } from '../../../data/pipeline';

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
