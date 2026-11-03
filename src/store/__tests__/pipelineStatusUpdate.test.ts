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

  // goodparts-bs5 (PERF-06): a duplicate realtime row or a 4 s poll tick that repeats what the
  // store already holds must not replace the map, or every subscriber re-renders for nothing.
  describe('an event that changes nothing', () => {
    const running = { status: 'analyzing', fraction: PIPELINE_STAGE_FRACTIONS.analyzing.fraction, finishedAt: undefined, errorMessage: undefined, lastStageKey: 'analyzing' };
    const done = { status: 'enriched', fraction: PIPELINE_STAGE_FRACTIONS.enriched.fraction, finishedAt: 5000, errorMessage: undefined, lastStageKey: 'analyzing' };

    it('is a no-op when it repeats a running stage', () => {
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: running }, pipelineErrors: {} }, 'e1', 'analyzing', 4000, null, 9000)).toBeNull();
    });

    it('is a no-op when it repeats a finish at the same time', () => {
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: done }, pipelineErrors: {} }, 'e1', 'enriched', 5000, null, 9000)).toBeNull();
    });

    it('keeps the first finish time when a poll repeats the finish with no time of its own', () => {
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: done }, pipelineErrors: {} }, 'e1', 'enriched', undefined, null, 9000)).toBeNull();
    });

    it('still clears a listener error, leaving the unchanged statuses map as it was', () => {
      const state = { pipelineStatuses: { e1: running }, pipelineErrors: { e1: 'offline' } };
      const update = computePipelineSnapshotUpdate(state, 'e1', 'analyzing', undefined, null, 9000);
      expect(update).toEqual({ pipelineErrors: {} });
    });

    it('writes when the finish moves, or the failure message changes', () => {
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: done }, pipelineErrors: {} }, 'e1', 'enriched', 6000, null)?.pipelineStatuses?.e1.finishedAt).toBe(6000);
      const failed = { ...done, status: 'failed', fraction: null, errorMessage: 'a' };
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: failed }, pipelineErrors: {} }, 'e1', 'failed', 5000, 'b')?.pipelineStatuses?.e1.errorMessage).toBe('b');
    });

    it('writes when the stored record carries a field the comparison does not know', () => {
      const stored = { ...running, legacyNote: 'from an older build' } as typeof running;
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: stored }, pipelineErrors: {} }, 'e1', 'analyzing', 4000, null)?.pipelineStatuses?.e1).toEqual(running);
    });

    it('writes when the stage moves on', () => {
      expect(computePipelineSnapshotUpdate({ pipelineStatuses: { e1: running }, pipelineErrors: {} }, 'e1', 'enriched', 7000, null)?.pipelineStatuses?.e1.status).toBe('enriched');
    });
  });
});
