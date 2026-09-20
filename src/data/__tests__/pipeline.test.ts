import {
  ENTRY_STAGES,
  KNOWN_ENTRY_STATUSES,
  PipelineJob,
  entryStagesFor,
  entryStatusStageIndex,
  agoText,
  bannerCopy,
  elapsedText,
  isSameLocalDay,
  jobProgress,
  pipelineStatusToStageIndex,
  stageStatusFor,
  stagesFor,
  subIndexFor,
} from '../pipeline';

function makeJob(overrides: Partial<PipelineJob> = {}): PipelineJob {
  return {
    id: 'e1',
    type: 'entry',
    title: 'Test',
    state: 'running',
    stageIndex: 0,
    stageKey: ENTRY_STAGES[0].key,
    stageProgress: 0,
    subIndex: 0,
    ...overrides,
  };
}

describe('stagesFor', () => {
  it('returns ENTRY_STAGES for entry and reanalysis', () => {
    expect(stagesFor({ type: 'entry' })).toBe(ENTRY_STAGES);
    expect(stagesFor({ type: 'reanalysis' })).toBe(ENTRY_STAGES);
  });

  it('returns 3 stages for digest, insights, refinement, longitudinal', () => {
    expect(stagesFor({ type: 'digest' })).toHaveLength(3);
    expect(stagesFor({ type: 'insights' })).toHaveLength(3);
    expect(stagesFor({ type: 'refinement' })).toHaveLength(3);
    expect(stagesFor({ type: 'longitudinal' })).toHaveLength(3);
  });

  it('falls back to ENTRY_STAGES for unknown job types', () => {
    expect(stagesFor({ type: 'nonexistent' as any })).toBe(ENTRY_STAGES);
  });
});

describe('pipelineStatusToStageIndex', () => {
  it('returns the matching index for known statuses', () => {
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, 'transcribing')).toBe(0);
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, 'received')).toBe(1);
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, 'cleaning')).toBe(2);
    // The LAST drawn stage, whichever shape this build has: the Supabase journey ends at
    // mapping, the Firebase fallback still draws forecast and synthesis (GOO-553). Naming
    // 'synthesizing' here asserted the Firebase shape and failed under the other one.
    const last = ENTRY_STAGES[ENTRY_STAGES.length - 1]!.key;
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, last)).toBe(ENTRY_STAGES.length - 1);
  });

  it('returns -1 for unknown statuses (callers must handle)', () => {
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, 'unknown')).toBe(-1);
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, '')).toBe(-1);
    expect(pipelineStatusToStageIndex(ENTRY_STAGES, 'enriched')).toBe(-1);
  });
});

describe('jobProgress', () => {
  it('returns 1 for done jobs regardless of stageIndex', () => {
    expect(jobProgress(makeJob({ state: 'done', stageIndex: 0, stageProgress: 0 }))).toBe(1);
  });

  it('combines stageIndex and stageProgress', () => {
    const total = ENTRY_STAGES.length;
    expect(jobProgress(makeJob({ stageIndex: 0, stageProgress: 0 }))).toBeCloseTo(0);
    expect(jobProgress(makeJob({ stageIndex: 0, stageProgress: 0.5 }))).toBeCloseTo(0.5 / total);
    expect(jobProgress(makeJob({ stageIndex: total - 1, stageProgress: 1 }))).toBeCloseTo(1);
  });

  it('clamps out-of-bounds inputs', () => {
    expect(jobProgress(makeJob({ stageIndex: -5, stageProgress: -1 }))).toBe(0);
    expect(jobProgress(makeJob({ stageIndex: 99, stageProgress: 2 }))).toBe(1);
  });
});

describe('subIndexFor', () => {
  it('returns 0 for empty sub arrays', () => {
    expect(subIndexFor({ ...ENTRY_STAGES[0], sub: [] }, 0.5)).toBe(0);
  });

  it('maps stageProgress to a sub-step index', () => {
    const stage = ENTRY_STAGES[3];
    expect(subIndexFor(stage, 0)).toBe(0);
    expect(subIndexFor(stage, 1)).toBe(stage.sub.length - 1);
    expect(subIndexFor(stage, 0.5)).toBe(Math.floor(0.5 * stage.sub.length));
  });

  it('clamps out-of-range progress', () => {
    const stage = ENTRY_STAGES[3];
    expect(subIndexFor(stage, -1)).toBe(0);
    expect(subIndexFor(stage, 2)).toBe(stage.sub.length - 1);
  });
});

describe('stageStatusFor', () => {
  it('reports done for completed jobs at every index', () => {
    const job = makeJob({ state: 'done', stageIndex: ENTRY_STAGES.length - 1 });
    ENTRY_STAGES.forEach((_, i) => expect(stageStatusFor(job, i)).toBe('done'));
  });

  it('marks earlier stages done, current failed, later upcoming on failure', () => {
    const job = makeJob({ state: 'failed', stageIndex: 2 });
    expect(stageStatusFor(job, 0)).toBe('done');
    expect(stageStatusFor(job, 1)).toBe('done');
    expect(stageStatusFor(job, 2)).toBe('failed');
    expect(stageStatusFor(job, 3)).toBe('upcoming');
  });

  it('distinguishes active/paused/queued at the current stage while running', () => {
    expect(stageStatusFor(makeJob({ state: 'running', stageIndex: 1 }), 1)).toBe('active');
    expect(stageStatusFor(makeJob({ state: 'paused', stageIndex: 1 }), 1)).toBe('paused');
    expect(stageStatusFor(makeJob({ state: 'queued', stageIndex: 1 }), 1)).toBe('queued');
  });

  it('marks earlier stages done and later stages upcoming while running', () => {
    const job = makeJob({ state: 'running', stageIndex: 2 });
    expect(stageStatusFor(job, 0)).toBe('done');
    expect(stageStatusFor(job, 3)).toBe('upcoming');
  });
});

describe('bannerCopy', () => {
  const stages = ENTRY_STAGES.slice(0, 2);

  it('headlines failures when nothing else is running', () => {
    expect(bannerCopy({ runningCount: 0, waitingCount: 0, failedCount: 1, runningStages: [] }).headline)
      .toBe('1 job needs you');
    expect(bannerCopy({ runningCount: 0, waitingCount: 0, failedCount: 3, runningStages: [] }).headline)
      .toBe('3 jobs need you');
  });

  it('headlines running counts when present', () => {
    expect(bannerCopy({ runningCount: 1, waitingCount: 0, failedCount: 0, runningStages: stages }).headline)
      .toBe('Tending 1 thing');
    expect(bannerCopy({ runningCount: 2, waitingCount: 0, failedCount: 0, runningStages: stages }).headline)
      .toBe('Tending 2 things');
  });

  it('falls back to waiting count when nothing is running or failed', () => {
    expect(bannerCopy({ runningCount: 0, waitingCount: 4, failedCount: 0, runningStages: [] }).headline)
      .toBe('4 waiting to start');
  });

  it('shows running stage names in sub when running', () => {
    const copy = bannerCopy({ runningCount: 2, waitingCount: 0, failedCount: 0, runningStages: stages });
    expect(copy.sub).toContain(stages[0].gentle.toLowerCase());
  });

  it('keeps the failure sub consistent with the failure headline when waiting jobs coexist', () => {
    const copy = bannerCopy({ runningCount: 0, waitingCount: 3, failedCount: 1, runningStages: [] });
    expect(copy.headline).toBe('1 job needs you');
    expect(copy.sub).toBe('tap to resolve');
  });

  it('surfaces failure count in the sub when both running and failed jobs exist', () => {
    const single = bannerCopy({ runningCount: 2, waitingCount: 0, failedCount: 1, runningStages: stages });
    expect(single.headline).toBe('Tending 2 things');
    expect(single.sub).toContain('1 needs attention');

    const multi = bannerCopy({ runningCount: 3, waitingCount: 0, failedCount: 2, runningStages: stages });
    expect(multi.sub).toContain('2 need attention');
  });

  it('falls back to "tap to resolve" when all counts are zero', () => {
    const copy = bannerCopy({ runningCount: 0, waitingCount: 0, failedCount: 0, runningStages: [] });
    expect(copy.headline).toBe('0 waiting to start');
    expect(copy.sub).toBe('tap to resolve');
  });
});

describe('isSameLocalDay', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-03T12:00:00'));
  });
  afterEach(() => jest.useRealTimers());

  it('returns true for two timestamps on the same calendar day', () => {
    const morning = new Date('2026-06-03T01:00:00').getTime();
    const evening = new Date('2026-06-03T23:00:00').getTime();
    expect(isSameLocalDay(morning, evening)).toBe(true);
  });

  it('returns false for timestamps on different days', () => {
    const today = Date.now();
    const tomorrow = today + 24 * 60 * 60 * 1000;
    expect(isSameLocalDay(today, tomorrow)).toBe(false);
  });

  it('returns false for different months', () => {
    const may = new Date('2026-05-31T12:00:00').getTime();
    const june = new Date('2026-06-01T12:00:00').getTime();
    expect(isSameLocalDay(may, june)).toBe(false);
  });

  it('returns false for different years', () => {
    const lastYear = new Date('2025-12-31T12:00:00').getTime();
    const thisYear = new Date('2026-01-01T12:00:00').getTime();
    expect(isSameLocalDay(lastYear, thisYear)).toBe(false);
  });

  it('defaults b to Date.now()', () => {
    const yesterday = Date.now() - 24 * 60 * 60 * 1000;
    expect(isSameLocalDay(yesterday)).toBe(false);
    expect(isSameLocalDay(Date.now())).toBe(true);
  });
});

describe('agoText', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-03T12:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('handles each boundary', () => {
    expect(agoText(Date.now())).toBe('just now');
    expect(agoText(Date.now() - 30 * 1000)).toBe('30s ago');
    expect(agoText(Date.now() - 5 * 60 * 1000)).toBe('5 min ago');
    expect(agoText(Date.now() - 3 * 60 * 60 * 1000)).toBe('3h ago');
    expect(agoText(Date.now() - 2 * 24 * 60 * 60 * 1000)).toBe('2d ago');
  });

  it('does not round up across unit boundaries', () => {
    expect(agoText(Date.now() - 59 * 1000)).toBe('59s ago');
    expect(agoText(Date.now() - (59 * 60 + 59) * 1000)).toBe('59 min ago');
    expect(agoText(Date.now() - (23 * 3600 + 59 * 60 + 59) * 1000)).toBe('23h ago');
  });
});

describe('elapsedText', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-03T12:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('formats seconds under a minute', () => {
    expect(elapsedText(Date.now() - 12 * 1000)).toBe('12s');
  });

  it('formats minutes+seconds beyond a minute', () => {
    expect(elapsedText(Date.now() - (90 * 1000))).toBe('1m 30s');
  });

  it('uses Math.floor so it does not roll the boundary early', () => {
    expect(elapsedText(Date.now() - 59 * 1000)).toBe('59s');
    expect(elapsedText(Date.now() - 59_900)).toBe('59s');
  });
});


describe('Supabase entry contract', () => {
  it('ends at mapping and reserves completion for the enriched entry', () => {
    const previous = process.env.EXPO_PUBLIC_USE_SUPABASE;
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    try {
      jest.isolateModules(() => {
        const pipeline = require('../pipeline') as typeof import('../pipeline');
        expect(pipeline.ENTRY_STAGES.map((stage) => stage.key)).toEqual([
          'transcribing', 'received', 'cleaning', 'analyzing', 'detecting_persons', 'mapping',
        ]);
        const utils = require('../pipelineUtils') as typeof import('../pipelineUtils');
        const snapshot = require('../../store/pipelineStatusUpdate') as typeof import('../../store/pipelineStatusUpdate');
        for (const [index, stage] of pipeline.ENTRY_STAGES.entries()) {
          const fraction = utils.STATUS_BASELINE_FRACTION[stage.key];
          expect(fraction).toBeGreaterThan(index / pipeline.ENTRY_STAGES.length);
          expect(fraction).toBeLessThan((index + 1) / pipeline.ENTRY_STAGES.length);
          expect(snapshot.PIPELINE_STAGE_FRACTIONS[stage.key].fraction).toBe(fraction);
        }
        expect(utils.STATUS_BASELINE_FRACTION.mapping).toBeGreaterThan(0.8);
        expect(pipeline.jobProgress(makeJob({ state: 'done' }))).toBe(1);
      });
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_USE_SUPABASE;
      else process.env.EXPO_PUBLIC_USE_SUPABASE = previous;
    }
  });
});

describe('entryStatusStageIndex (GOO-553 review)', () => {
  it('places a drawn status at its own index', () => {
    ENTRY_STAGES.forEach((stage, index) => {
      expect(entryStatusStageIndex(stage.key)).toBe(index);
    });
  });

  it('places a known-but-undrawn status at the last drawn stage, not at the first', () => {
    // An explicit stage list, not ENTRY_STAGES: under the Firebase shape every known
    // status IS drawn, so the undrawn branch would be unreachable and the assertion
    // vacuous — which is exactly what CI's branch threshold caught.
    const drawn = ENTRY_STAGES.filter((s) => s.key !== 'forecasting' && s.key !== 'synthesizing');
    expect(entryStatusStageIndex('forecasting', drawn)).toBe(drawn.length - 1);
    expect(entryStatusStageIndex('synthesizing', drawn)).toBe(drawn.length - 1);
    expect(entryStatusStageIndex('teleporting', drawn)).toBe(-1);

    // -1 was the old answer, and usePipelineJobs floors that to 0 — an entry an older
    // worker had nearly finished drew as "Transcribing" at 100%: barely started, when it
    // is nearly done. Every undrawn status is late-pipeline, so the last drawn stage is
    // the honest place for it.
    for (const status of KNOWN_ENTRY_STATUSES) {
      const index = entryStatusStageIndex(status);
      expect(index).toBeGreaterThanOrEqual(0);
      if (!ENTRY_STAGES.some((s) => s.key === status)) {
        expect(index).toBe(ENTRY_STAGES.length - 1);
      }
    }
  });

  it('still refuses to place a status it does not know', () => {
    expect(entryStatusStageIndex('teleporting')).toBe(-1);
  });
});

describe('entryStagesFor (GOO-553)', () => {
  // Both shapes asserted from one run. Reading process.env inside the expression made one
  // side dead code in whichever build was running, which is how a branch-coverage failure
  // reached CI while the suite passed locally.
  it('ends the Supabase journey at mapping', () => {
    const keys = entryStagesFor(true).map((stage) => stage.key);
    expect(keys[keys.length - 1]).toBe('mapping');
    expect(keys).not.toContain('forecasting');
    expect(keys).not.toContain('synthesizing');
  });

  it('keeps forecast and synthesis on the Firebase fallback', () => {
    const keys = entryStagesFor(false).map((stage) => stage.key);
    expect(keys.slice(-2)).toEqual(['forecasting', 'synthesizing']);
  });

  it('starts both shapes with the client-side legs', () => {
    for (const useSupabase of [true, false]) {
      expect(entryStagesFor(useSupabase).slice(0, 2).map((s) => s.key)).toEqual(['transcribing', 'received']);
    }
  });
});
