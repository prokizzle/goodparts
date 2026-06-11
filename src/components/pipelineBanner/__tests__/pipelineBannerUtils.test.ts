import {
  resolveRunningStage,
  summarizeBannerJobs,
  progressPercent,
  segmentTone,
} from '../pipelineBannerUtils';
import { PipelineJob, PipelineStage } from '../../../data/pipeline';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeStage(overrides: Partial<PipelineStage> = {}): PipelineStage {
  return {
    key: 'analyzing',
    gentle: 'Listening for parts',
    tech: 'analyzeEntry',
    fn: 'analyzeEntry',
    icon: 'people',
    tone: '#5c6b5a',
    sub: ['Pre-screening', 'Asking the model'],
    ...overrides,
  };
}

function makeJob(overrides: Partial<PipelineJob> = {}): PipelineJob {
  return {
    id: 'j1',
    type: 'entry',
    title: 'Test entry',
    state: 'running',
    stageIndex: 2,
    stageKey: 'analyzing',
    stageProgress: 0.5,
    subIndex: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// resolveRunningStage
// ---------------------------------------------------------------------------

describe('resolveRunningStage', () => {
  it('returns the stage at the current stageIndex', () => {
    const job = makeJob({ type: 'entry', stageIndex: 2 });
    const stage = resolveRunningStage(job);
    // ENTRY_STAGES[2] is 'analyzing'
    expect(stage.key).toBe('analyzing');
  });

  it('clamps a negative stageIndex to the first stage', () => {
    const job = makeJob({ type: 'entry', stageIndex: -5 });
    const stage = resolveRunningStage(job);
    expect(stage.key).toBe('received');
  });

  it('clamps a stageIndex beyond the last stage to the last stage', () => {
    const job = makeJob({ type: 'entry', stageIndex: 999 });
    const stage = resolveRunningStage(job);
    // ENTRY_STAGES has 7 elements; last is 'synthesizing'
    expect(stage.key).toBe('synthesizing');
  });

  it('returns stage for insights job type', () => {
    const job = makeJob({ type: 'insights', stageIndex: 0 });
    const stage = resolveRunningStage(job);
    expect(stage.key).toBe('gathering');
  });
});

// ---------------------------------------------------------------------------
// summarizeBannerJobs
// ---------------------------------------------------------------------------

describe('summarizeBannerJobs', () => {
  it('returns isIdle true when jobs array is empty', () => {
    const result = summarizeBannerJobs([]);
    expect(result.isIdle).toBe(true);
    expect(result.running).toHaveLength(0);
    expect(result.waiting).toHaveLength(0);
    expect(result.failed).toHaveLength(0);
    expect(result.runningStages).toHaveLength(0);
  });

  it('returns isIdle true when all jobs are done', () => {
    const jobs = [makeJob({ state: 'done' }), makeJob({ id: 'j2', state: 'done' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.isIdle).toBe(true);
  });

  it('returns isIdle false when there is a running job', () => {
    const jobs = [makeJob({ state: 'running' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.isIdle).toBe(false);
    expect(result.running).toHaveLength(1);
  });

  it('returns isIdle false when there is a queued job', () => {
    const jobs = [makeJob({ state: 'queued' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.isIdle).toBe(false);
    expect(result.waiting).toHaveLength(1);
  });

  it('returns isIdle false when there is a paused job', () => {
    const jobs = [makeJob({ state: 'paused' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.isIdle).toBe(false);
    expect(result.waiting).toHaveLength(1);
  });

  it('returns isIdle false when there is a failed job', () => {
    const jobs = [makeJob({ state: 'failed' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.isIdle).toBe(false);
    expect(result.failed).toHaveLength(1);
  });

  it('partitions mixed job states correctly', () => {
    const jobs = [
      makeJob({ id: 'r1', state: 'running' }),
      makeJob({ id: 'r2', state: 'running' }),
      makeJob({ id: 'q1', state: 'queued' }),
      makeJob({ id: 'p1', state: 'paused' }),
      makeJob({ id: 'f1', state: 'failed' }),
      makeJob({ id: 'd1', state: 'done' }),
    ];
    const result = summarizeBannerJobs(jobs);
    expect(result.running).toHaveLength(2);
    expect(result.waiting).toHaveLength(2);
    expect(result.failed).toHaveLength(1);
    expect(result.isIdle).toBe(false);
  });

  it('runningStages has same length as running jobs', () => {
    const jobs = [
      makeJob({ id: 'r1', state: 'running', stageIndex: 0 }),
      makeJob({ id: 'r2', state: 'running', stageIndex: 3 }),
    ];
    const result = summarizeBannerJobs(jobs);
    expect(result.runningStages).toHaveLength(2);
  });

  it('produces headline and sub strings', () => {
    const jobs = [makeJob({ state: 'running' })];
    const result = summarizeBannerJobs(jobs);
    expect(typeof result.headline).toBe('string');
    expect(result.headline.length).toBeGreaterThan(0);
    expect(typeof result.sub).toBe('string');
  });

  it('headline mentions failed count when only failed jobs exist', () => {
    const jobs = [makeJob({ state: 'failed' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.headline).toMatch(/need/i);
  });

  it('headline mentions waiting count when only queued jobs exist', () => {
    const jobs = [makeJob({ state: 'queued' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.headline).toMatch(/waiting/i);
  });

  it('headline mentions running count when running jobs present', () => {
    const jobs = [makeJob({ state: 'running' })];
    const result = summarizeBannerJobs(jobs);
    expect(result.headline).toMatch(/tending/i);
  });
});

// ---------------------------------------------------------------------------
// progressPercent
// ---------------------------------------------------------------------------

describe('progressPercent', () => {
  it('returns 100 for a done job', () => {
    const job = makeJob({ state: 'done' });
    expect(progressPercent(job)).toBe(100);
  });

  it('returns 0 for a job at stageIndex 0 with 0 stageProgress', () => {
    const job = makeJob({ state: 'running', stageIndex: 0, stageProgress: 0 });
    expect(progressPercent(job)).toBe(0);
  });

  it('returns a value between 0 and 100 for a mid-pipeline job', () => {
    const job = makeJob({ state: 'running', stageIndex: 3, stageProgress: 0.5 });
    const pct = progressPercent(job);
    expect(pct).toBeGreaterThan(0);
    expect(pct).toBeLessThan(100);
  });

  it('returns an integer (Math.round applied)', () => {
    const job = makeJob({ state: 'running', stageIndex: 1, stageProgress: 0.333 });
    const pct = progressPercent(job);
    expect(Number.isInteger(pct)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// segmentTone
// ---------------------------------------------------------------------------

describe('segmentTone', () => {
  it('returns the stage tone when stage is provided', () => {
    const stage = makeStage({ tone: '#abc123' });
    expect(segmentTone(stage, '#fallback')).toBe('#abc123');
  });

  it('returns the fallback color when stage is undefined', () => {
    expect(segmentTone(undefined, '#fallback')).toBe('#fallback');
  });

  it('returns the fallback color when stage tone is an empty string', () => {
    const stage = makeStage({ tone: '' });
    // empty string is falsy — falls back
    expect(segmentTone(stage, '#fallback')).toBe('#fallback');
  });
});
