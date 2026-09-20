import {
  computePipelineSnapshotUpdate,
  isTerminalPipelineStatus,
  PIPELINE_STAGE_FRACTIONS,
} from '../pipelineStatusUpdate';

describe('pipelineStatusUpdate', () => {
  it('recognizes terminal statuses', () => {
    expect(isTerminalPipelineStatus('enriched')).toBe(true);
    expect(isTerminalPipelineStatus('failed')).toBe(true);
    expect(isTerminalPipelineStatus('analyzing')).toBe(false);
  });

  it('returns null when there is nothing to update', () => {
    expect(computePipelineSnapshotUpdate(
      { pipelineStatuses: {}, pipelineErrors: {} },
      'e1',
      'unknown',
      undefined,
      null,
    )).toBeNull();
  });

  it('updates a recognized stage and clears a prior listener error', () => {
    const update = computePipelineSnapshotUpdate(
      {
        pipelineStatuses: {},
        pipelineErrors: { e1: 'offline' },
      },
      'e1',
      'analyzing',
      1_000,
      null,
      2_000,
    );
    expect(update?.pipelineErrors).toEqual({});
    expect(update?.pipelineStatuses?.e1).toMatchObject({
      status: 'analyzing',
      fraction: PIPELINE_STAGE_FRACTIONS.analyzing.fraction,
      lastStageKey: 'analyzing',
    });
  });

  it('records failed terminal state with the last seen stage key', () => {
    const update = computePipelineSnapshotUpdate(
      {
        pipelineStatuses: {
          e1: { status: 'mapping', fraction: 0.7, lastStageKey: 'mapping' },
        },
        pipelineErrors: {},
      },
      'e1',
      'failed',
      5_000,
      'boom',
      6_000,
    );
    expect(update?.pipelineStatuses?.e1).toMatchObject({
      status: 'failed',
      finishedAt: 5_000,
      errorMessage: 'boom',
      lastStageKey: 'mapping',
    });
  });

  it('stamps a terminal status with now when the event carries no updated time', () => {
    const update = computePipelineSnapshotUpdate(
      { pipelineStatuses: {}, pipelineErrors: {} },
      'e1',
      'enriched',
      undefined,
      null,
      6_000,
    );
    expect(update?.pipelineStatuses?.e1).toMatchObject({ status: 'enriched', finishedAt: 6_000 });
  });

  it('defaults a failed-first entry to the received stage when nothing was seen before it', () => {
    const update = computePipelineSnapshotUpdate(
      { pipelineStatuses: {}, pipelineErrors: {} },
      'e1',
      'failed',
      5_000,
      'boom',
      6_000,
    );
    expect(update?.pipelineStatuses?.e1).toMatchObject({ lastStageKey: 'received' });
  });

  it('falls back to the prior status when the prior record predates lastStageKey', () => {
    const update = computePipelineSnapshotUpdate(
      {
        pipelineStatuses: { e1: { status: 'cleaning', fraction: 0.3 } },
        pipelineErrors: {},
      },
      'e1',
      'failed',
      5_000,
      'boom',
      6_000,
    );
    expect(update?.pipelineStatuses?.e1).toMatchObject({ lastStageKey: 'cleaning' });
  });

  it('clears a listener error for an unrecognized status without writing a stage', () => {
    const update = computePipelineSnapshotUpdate(
      {
        pipelineStatuses: { e1: { status: 'mapping', fraction: 0.7 } },
        pipelineErrors: { e1: 'offline' },
      },
      'e1',
      'unknown',
      undefined,
      null,
    );
    expect(update?.pipelineErrors).toEqual({});
    expect(update?.pipelineStatuses).toBeUndefined();
  });

  it('leaves the error message unset when a failure carries a non-string error', () => {
    const update = computePipelineSnapshotUpdate(
      { pipelineStatuses: {}, pipelineErrors: {} },
      'e1',
      'failed',
      5_000,
      { message: 'boom' },
      6_000,
    );
    expect(update?.pipelineStatuses?.e1.errorMessage).toBeUndefined();
  });
});
