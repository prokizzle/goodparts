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

// GOO-684: reanalyze_entry is one of the four RPCs that refuse a withdrawn account, so this
// surface receives that refusal too. Like the quota it is a policy working, not a fault: words
// rather than the bare code, and no Sentry event.
it('treats a consent withdrawal as a refusal, not a fault', () => {
  const outcome = retryOutcome(new Error('processing_withdrawn [code=P0001]'), 'fallback');
  expect(outcome.report).toBe(false);
  expect(outcome.message).not.toContain('processing_withdrawn');
  expect(outcome.message.toLowerCase()).toContain('existing entries');
});

