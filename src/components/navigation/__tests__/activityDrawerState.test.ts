import {
  activityDrawerFooterLabel,
  activityDrawerRowLabel,
  shouldShowPeek,
  peekSummary,
  stageForJob,
  ACTIVITY_DRAWER_MAX_ROWS,
} from '../activityDrawerState';
import { jobProgress, type PipelineJob, ENTRY_STAGES } from '../../../data/pipeline';

const job = (over: Partial<PipelineJob> = {}): PipelineJob => ({
  id: 'e1',
  type: 'entry',
  title: 'Voice entry',
  state: 'running',
  stageIndex: 2,
  stageKey: 'cleaning',
  stageProgress: 0.5,
  subIndex: 0,
  ...over,
});

describe('shouldShowPeek', () => {
  it('shows the strip when work is in flight and no take is recording', () => {
    expect(shouldShowPeek(1, false)).toBe(true);
  });

  it('hides the strip while recording, so only one full-width surface exists', () => {
    expect(shouldShowPeek(3, true)).toBe(false);
  });

  it('hides the strip when nothing is in flight', () => {
    expect(shouldShowPeek(0, false)).toBe(false);
  });

  it('hides the strip when nothing is in flight and a take is recording', () => {
    expect(shouldShowPeek(0, true)).toBe(false);
  });
});

describe('peekSummary', () => {
  it('returns null for an empty job list', () => {
    expect(peekSummary([])).toBeNull();
  });

  it('names the stage of a single job and reports no count suffix', () => {
    const summary = peekSummary([job({ stageIndex: 2 })]);
    expect(summary).not.toBeNull();
    expect(summary?.label).toBe('Tidying the words');
    expect(summary?.accessibilityLabel).toBe('Activity. Tidying the words, 1 in progress');
    expect(summary?.progress).toBeGreaterThan(0);
    expect(summary?.progress).toBeLessThanOrEqual(1);
  });

  it('names a shared stage and averages progress across every job', () => {
    const jobs = [
      job({ id: 'a', stageIndex: 3, stageProgress: 0 }),
      job({ id: 'b', stageIndex: 3, stageProgress: 1 }),
    ];
    const summary = peekSummary(jobs);
    expect(summary?.label).toBe('Listening for parts · 2');
    expect(summary?.accessibilityLabel).toBe('Activity. Listening for parts, 2 in progress');
    expect(summary?.progress).toBeCloseTo(
      (jobProgress(jobs[0]) + jobProgress(jobs[1])) / jobs.length,
    );
  });

  it('uses neutral copy when jobs are at different stages', () => {
    const summary = peekSummary([job({ id: 'a', stageIndex: 3 }), job({ id: 'b', stageIndex: 2 })]);
    expect(summary?.label).toBe('Tending 2 things');
    expect(summary?.accessibilityLabel).toBe('Activity. Tending 2 things');
  });

  it('clamps a stage index above the last stage', () => {
    const summary = peekSummary([job({ stageIndex: 999 })]);
    // The last drawn stage's own copy: which stage that is depends on the build's shape
    // (GOO-553), so read it rather than naming the Firebase one.
    expect(summary?.label).toBe(ENTRY_STAGES[ENTRY_STAGES.length - 1]!.gentle);
  });

  it('clamps a negative stage index to the first stage', () => {
    const summary = peekSummary([job({ stageIndex: -4 })]);
    expect(summary?.label).toBe('Transcribing');
  });

  it('exposes a row cap for the expanded drawer', () => {
    expect(ACTIVITY_DRAWER_MAX_ROWS).toBeGreaterThan(0);
  });
});

describe('activityDrawerFooterLabel', () => {
  it('links to the complete activity list when every job fits', () => {
    expect(activityDrawerFooterLabel(ACTIVITY_DRAWER_MAX_ROWS)).toBe('See all activity');
  });

  it('quantifies one hidden job', () => {
    expect(activityDrawerFooterLabel(ACTIVITY_DRAWER_MAX_ROWS + 1)).toBe(
      'See 1 more in Activity',
    );
  });

  it('quantifies several hidden jobs', () => {
    expect(activityDrawerFooterLabel(ACTIVITY_DRAWER_MAX_ROWS + 3)).toBe(
      'See 3 more in Activity',
    );
  });
});

describe('stageForJob', () => {
  it('returns the stage at the job\'s current index', () => {
    expect(stageForJob(job({ stageIndex: 2 })).gentle).toBe('Tidying the words');
  });

  it('clamps an index above the last stage', () => {
    expect(stageForJob(job({ stageIndex: 999 })).gentle).toBe(ENTRY_STAGES[ENTRY_STAGES.length - 1]!.gentle);
  });

  it('clamps a negative index to the first stage', () => {
    expect(stageForJob(job({ stageIndex: -4 })).gentle).toBe('Transcribing');
  });
});

// goodparts-rmr (A11Y-10): the row's label replaces the card it wraps, so it carries what the card
// shows: the headline status, and the percent while running.
describe('activityDrawerRowLabel', () => {
  it('names a running job with its stage and percent', () => {
    const running = job();
    const pct = Math.round(jobProgress(running) * 100);
    expect(activityDrawerRowLabel(running)).toBe(`Voice entry. ${stageForJob(running).gentle}, ${pct}%`);
  });

  it('names a waiting, failed or finished job by its headline, with no percent', () => {
    expect(activityDrawerRowLabel(job({ state: 'queued' }))).toBe('Voice entry. Waiting');
    expect(activityDrawerRowLabel(job({ state: 'failed' }))).toBe("Voice entry. Couldn't finish");
    expect(activityDrawerRowLabel(job({ state: 'done' }))).toBe('Voice entry. Tended');
  });
});
