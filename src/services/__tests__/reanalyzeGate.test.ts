import {
  REANALYZE_QUOTA_MARKER,
  REANALYZE_QUOTA_MESSAGE,
  isReanalyzeQuotaRefusal,
  retryOutcome,
} from '../reanalyzeGate';

const FALLBACK = 'Generic copy.';

// The shape fromPostgrestError actually produces: the marker plus the appended code.
const quotaError = () => new Error(`${REANALYZE_QUOTA_MARKER} [code=P0001]`);

describe('isReanalyzeQuotaRefusal', () => {
  it('recognises the refusal inside the decorated PostgREST message', () => {
    expect(isReanalyzeQuotaRefusal(quotaError())).toBe(true);
  });

  it('does not recognise an ordinary failure', () => {
    expect(isReanalyzeQuotaRefusal(new Error('Network request failed'))).toBe(false);
  });

  it('does not recognise a non-Error, which a rejected promise can carry', () => {
    expect(isReanalyzeQuotaRefusal(REANALYZE_QUOTA_MARKER)).toBe(false);
    expect(isReanalyzeQuotaRefusal(null)).toBe(false);
  });
});

describe('retryOutcome', () => {
  it('gives the limit its own copy and keeps it out of Sentry', () => {
    // The point of the whole module: a user who spent their five re-runs is not a fault
    // report, and must not be told their connection is broken.
    expect(retryOutcome(quotaError(), FALLBACK)).toEqual({
      message: REANALYZE_QUOTA_MESSAGE,
      report: false,
    });
  });

  it('reports a real failure with the surface’s own fallback copy', () => {
    expect(retryOutcome(new Error('Network request failed'), FALLBACK)).toEqual({
      message: FALLBACK,
      report: true,
    });
  });

  it('reports a thrown non-Error rather than swallowing it', () => {
    expect(retryOutcome('boom', FALLBACK)).toEqual({ message: FALLBACK, report: true });
  });
});
