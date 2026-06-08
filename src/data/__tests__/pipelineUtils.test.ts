import {
  STATUS_TO_STATE,
  STATUS_BASELINE_FRACTION,
  isRunningStatus,
  BACKEND_STAGE_NAME_TO_KEY,
  failedStageIndexFromError,
} from '../pipelineUtils';

describe('STATUS_TO_STATE', () => {
  it('maps processing statuses to running', () => {
    expect(STATUS_TO_STATE.received).toBe('running');
    expect(STATUS_TO_STATE.cleaning).toBe('running');
    expect(STATUS_TO_STATE.analyzing).toBe('running');
    expect(STATUS_TO_STATE.detecting_persons).toBe('running');
    expect(STATUS_TO_STATE.mapping).toBe('running');
    expect(STATUS_TO_STATE.forecasting).toBe('running');
    expect(STATUS_TO_STATE.synthesizing).toBe('running');
  });

  it('maps enriched to done', () => {
    expect(STATUS_TO_STATE.enriched).toBe('done');
  });

  it('maps failed to failed', () => {
    expect(STATUS_TO_STATE.failed).toBe('failed');
  });
});

describe('STATUS_BASELINE_FRACTION', () => {
  it('provides fractions that increase monotonically through the pipeline', () => {
    const values = [
      STATUS_BASELINE_FRACTION.received,
      STATUS_BASELINE_FRACTION.cleaning,
      STATUS_BASELINE_FRACTION.analyzing,
      STATUS_BASELINE_FRACTION.detecting_persons,
      STATUS_BASELINE_FRACTION.mapping,
      STATUS_BASELINE_FRACTION.forecasting,
      STATUS_BASELINE_FRACTION.synthesizing,
    ];
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThan(values[i - 1]);
    }
  });

  it('maps enriched to 1', () => {
    expect(STATUS_BASELINE_FRACTION.enriched).toBe(1);
  });
});

describe('isRunningStatus', () => {
  it('returns true for all processing statuses', () => {
    expect(isRunningStatus('received')).toBe(true);
    expect(isRunningStatus('cleaning')).toBe(true);
    expect(isRunningStatus('analyzing')).toBe(true);
    expect(isRunningStatus('mapping')).toBe(true);
    expect(isRunningStatus('synthesizing')).toBe(true);
  });

  it('returns false for terminal statuses', () => {
    expect(isRunningStatus('enriched')).toBe(false);
    expect(isRunningStatus('failed')).toBe(false);
  });

  it('returns false for unknown statuses', () => {
    expect(isRunningStatus('unknown')).toBe(false);
    expect(isRunningStatus('')).toBe(false);
    expect(isRunningStatus('transcribing')).toBe(false);
  });
});

describe('BACKEND_STAGE_NAME_TO_KEY', () => {
  it('maps each backend stage to a known ENTRY_STAGES key', () => {
    expect(BACKEND_STAGE_NAME_TO_KEY.cleanup).toBe('cleaning');
    expect(BACKEND_STAGE_NAME_TO_KEY.analyze).toBe('analyzing');
    expect(BACKEND_STAGE_NAME_TO_KEY.detect_persons).toBe('detecting_persons');
    expect(BACKEND_STAGE_NAME_TO_KEY.summarize_persons).toBe('detecting_persons');
    expect(BACKEND_STAGE_NAME_TO_KEY.map_relationships).toBe('mapping');
    expect(BACKEND_STAGE_NAME_TO_KEY.forecast).toBe('forecasting');
    expect(BACKEND_STAGE_NAME_TO_KEY.synthesize_memory).toBe('synthesizing');
    expect(BACKEND_STAGE_NAME_TO_KEY.embed_entry).toBe('synthesizing');
    expect(BACKEND_STAGE_NAME_TO_KEY.find_connections).toBe('synthesizing');
  });
});

describe('failedStageIndexFromError', () => {
  it('returns -1 when analysisError is undefined', () => {
    expect(failedStageIndexFromError(undefined)).toBe(-1);
  });

  it('returns -1 when analysisError is empty string', () => {
    expect(failedStageIndexFromError('')).toBe(-1);
  });

  it('returns -1 when analysisError does not match the prefix pattern', () => {
    expect(failedStageIndexFromError('something went wrong')).toBe(-1);
    expect(failedStageIndexFromError('no prefix here')).toBe(-1);
  });

  it('returns -1 for an unknown backend stage name', () => {
    expect(failedStageIndexFromError('unknown_stage: something failed')).toBe(-1);
  });

  it('returns the correct stage index for a known backend stage', () => {
    const idx = failedStageIndexFromError('cleanup: transcript was empty');
    expect(idx).toBeGreaterThanOrEqual(0);
    // cleanup → cleaning → index 1 in ENTRY_STAGES
    expect(idx).toBe(1);
  });

  it('returns the correct index for later pipeline stages', () => {
    expect(failedStageIndexFromError('analyze: model error')).toBe(2);
    expect(failedStageIndexFromError('forecast: timeout')).toBe(5);
    expect(failedStageIndexFromError('synthesize_memory: embedding failed')).toBe(6);
  });

  it('handles stage names with underscores', () => {
    const idx = failedStageIndexFromError('detect_persons: no persons found');
    expect(idx).toBe(3);
  });
});
