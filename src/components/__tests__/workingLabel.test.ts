import { workingLabel, jobToneColor } from '../workingLabel';
import { Colors } from '../../design-tokens/colors';

describe('workingLabel', () => {
  it('shows the failed stage name for failed jobs', () => {
    expect(workingLabel({ state: 'failed', failedStage: 'Cleaning', stageKey: 'cleaning' }))
      .toBe("Couldn't finish - Cleaning");
  });

  it('falls back to "Needs you" for failed jobs without a stage name', () => {
    expect(workingLabel({ state: 'failed', failedStage: undefined, stageKey: 'cleaning' }))
      .toBe('Needs you');
  });

  it('shows paused message', () => {
    expect(workingLabel({ state: 'paused', failedStage: undefined, stageKey: 'received' }))
      .toBe('Paused - waiting for Wi-Fi');
  });

  it('shows queued message', () => {
    expect(workingLabel({ state: 'queued', failedStage: undefined, stageKey: 'received' }))
      .toBe('Waiting in line');
  });

  it('shows the current stage gentle name for running jobs', () => {
    expect(workingLabel({
      state: 'running',
      failedStage: undefined,
      stageKey: 'analyzing',
      stage: { gentle: 'Listening for parts' },
    })).toBe('Listening for parts...');
  });

  it('falls back to stageKey when stage object is missing', () => {
    expect(workingLabel({ state: 'running', failedStage: undefined, stageKey: 'analyzing' }))
      .toBe('analyzing...');
  });
});

describe('jobToneColor', () => {
  it('returns error color for failed', () => {
    expect(jobToneColor({ state: 'failed' })).toBe(Colors.error);
  });

  it('returns accent color for non-failed states', () => {
    expect(jobToneColor({ state: 'running' })).toBe(Colors.accent);
    expect(jobToneColor({ state: 'done' })).toBe(Colors.accent);
    expect(jobToneColor({ state: 'queued' })).toBe(Colors.accent);
  });
});
