import {
  shouldShowPeek,
  peekSummary,
  stageForJob,
  ACTIVITY_DRAWER_MAX_ROWS,
  activityControlMode,
} from '../activityDrawerState';
import type { PipelineJob } from '../../../data/pipeline';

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
    expect(summary?.count).toBe(1);
    expect(summary?.progress).toBeGreaterThan(0);
    expect(summary?.progress).toBeLessThanOrEqual(1);
  });

  it('uses the first job for the label and reports the full count', () => {
    const summary = peekSummary([job({ id: 'a', stageIndex: 3 }), job({ id: 'b' })]);
    expect(summary?.label).toBe('Listening for parts');
    expect(summary?.count).toBe(2);
  });

  it('clamps a stage index above the last stage', () => {
    const summary = peekSummary([job({ stageIndex: 999 })]);
    expect(summary?.label).toBe('Weaving connections');
  });

  it('clamps a negative stage index to the first stage', () => {
    const summary = peekSummary([job({ stageIndex: -4 })]);
    expect(summary?.label).toBe('Transcribing');
  });

  it('exposes a row cap for the expanded drawer', () => {
    expect(ACTIVITY_DRAWER_MAX_ROWS).toBeGreaterThan(0);
  });
});

describe('activityControlMode', () => {
  it('navigates when the peek is not eligible', () => {
    expect(activityControlMode(false, false)).toBe('navigate');
  });

  it('navigates even if a stale open flag is set, because the drawer cannot show', () => {
    expect(activityControlMode(false, true)).toBe('navigate');
  });

  it('reports collapsed when the peek is eligible and the drawer is shut', () => {
    expect(activityControlMode(true, false)).toBe('collapsed');
  });

  it('reports expanded when the peek is eligible and the drawer is open', () => {
    expect(activityControlMode(true, true)).toBe('expanded');
  });
});

describe('stageForJob', () => {
  it('returns the stage at the job\'s current index', () => {
    expect(stageForJob(job({ stageIndex: 2 })).gentle).toBe('Tidying the words');
  });

  it('clamps an index above the last stage', () => {
    expect(stageForJob(job({ stageIndex: 999 })).gentle).toBe('Weaving connections');
  });

  it('clamps a negative index to the first stage', () => {
    expect(stageForJob(job({ stageIndex: -4 })).gentle).toBe('Transcribing');
  });
});
