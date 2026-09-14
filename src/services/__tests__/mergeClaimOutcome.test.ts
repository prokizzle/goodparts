import {
  classifyClaimFailure,
  isGateWedged,
  outcomeForFailure,
  reloadOwedAfter,
  shouldReportClaimFailure,
  type ClaimRpcFailure,
  type PendingClaimOutcome,
} from '../mergeClaimOutcome';
import { NoSupabaseSessionError } from '../../supabase/sessionRead';

const calm = { aborted: false, sessionMoved: false };

describe('classifyClaimFailure', () => {
  it('reads an aborted call as aborted, even when the error names a spent code', () => {
    // The client stopped listening; the server may still have committed. Nothing about the
    // claim is known, so it must never be cleared on the strength of this attempt.
    expect(
      classifyClaimFailure({ message: 'claim_not_found' }, { aborted: true, sessionMoved: false }),
    ).toBe('aborted');
  });

  it('recognises the expected-caller guard', () => {
    expect(classifyClaimFailure({ message: 'session_mismatch' }, calm)).toBe('session_mismatch');
  });

  it.each(['claim_not_found', 'not_anonymous', 'cannot_claim_self'] as const)(
    'finds the spent code %s inside the message',
    (code) => {
      expect(classifyClaimFailure({ message: `P0001: ${code}` }, calm)).toBe(code);
    },
  );

  it('prefers a spent code over a session that has since moved', () => {
    // The code is a fact about the claim; the session change is only a possible reason.
    expect(
      classifyClaimFailure({ message: 'claim_not_found' }, { aborted: false, sessionMoved: true }),
    ).toBe('claim_not_found');
  });

  it('reads a call made with no session as the session having moved', () => {
    expect(classifyClaimFailure(new NoSupabaseSessionError(), calm)).toBe('session_moved');
  });

  it('reads a generic failure after the session moved as the session having moved', () => {
    expect(
      classifyClaimFailure(new Error('Network request failed'), {
        aborted: false,
        sessionMoved: true,
      }),
    ).toBe('session_moved');
  });

  it('reads anything else as a plain error', () => {
    expect(classifyClaimFailure(new Error('Network request failed'), calm)).toBe('error');
    expect(classifyClaimFailure('boom', calm)).toBe('error');
    expect(classifyClaimFailure(null, calm)).toBe('error');
    // supabase-js rejects with plain objects, not always with a string message.
    expect(classifyClaimFailure({ message: 42 }, calm)).toBe('error');
  });
});

describe('outcomeForFailure', () => {
  it.each(['claim_not_found', 'not_anonymous', 'cannot_claim_self'] as const)(
    'spends the claim on %s',
    (failure) => {
      expect(outcomeForFailure(failure)).toEqual({ kind: 'spent', reason: failure });
    },
  );

  it.each(['aborted', 'session_mismatch', 'session_moved', 'error'] as const)(
    'keeps the claim on %s',
    (failure) => {
      expect(outcomeForFailure(failure)).toEqual({ kind: 'kept', reason: failure });
    },
  );
});

describe('reloadOwedAfter', () => {
  it('owes a reload after a merge', () => {
    expect(reloadOwedAfter({ kind: 'merged' })).toBe(true);
  });

  it('owes a reload after claim_not_found, which may be an earlier attempt that committed', () => {
    expect(reloadOwedAfter({ kind: 'spent', reason: 'claim_not_found' })).toBe(true);
  });

  it.each<PendingClaimOutcome>([
    { kind: 'busy' },
    { kind: 'none' },
    { kind: 'held', reason: 'destination' },
    { kind: 'held', reason: 'not-permanent' },
    { kind: 'kept', reason: 'error' },
    { kind: 'spent', reason: 'not_anonymous' },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ])('owes nothing after %o', (outcome) => {
    expect(reloadOwedAfter(outcome)).toBe(false);
  });
});

describe('shouldReportClaimFailure', () => {
  const silent: ClaimRpcFailure[] = ['session_mismatch', 'session_moved', 'cannot_claim_self'];

  it.each(silent)('never reports %s, from either caller', (failure) => {
    expect(shouldReportClaimFailure(failure, 'bootstrap', false)).toBe(false);
    expect(shouldReportClaimFailure(failure, 'foreground', false)).toBe(false);
  });

  it.each(['claim_not_found', 'not_anonymous'] as const)(
    'reports %s from bootstrap, and once per token from the foreground',
    (failure) => {
      expect(shouldReportClaimFailure(failure, 'bootstrap', false)).toBe(true);
      expect(shouldReportClaimFailure(failure, 'bootstrap', true)).toBe(true);
      expect(shouldReportClaimFailure(failure, 'foreground', false)).toBe(true);
      expect(shouldReportClaimFailure(failure, 'foreground', true)).toBe(false);
    },
  );

  it.each(['error', 'aborted'] as const)('always reports %s from bootstrap', (failure) => {
    expect(shouldReportClaimFailure(failure, 'bootstrap', false)).toBe(true);
    expect(shouldReportClaimFailure(failure, 'bootstrap', true)).toBe(true);
  });

  it.each(['error', 'aborted'] as const)(
    'reports %s from the foreground once per token',
    (failure) => {
      // An offline device resumes many times while a claim lives; one event says it all.
      expect(shouldReportClaimFailure(failure, 'foreground', false)).toBe(true);
      expect(shouldReportClaimFailure(failure, 'foreground', true)).toBe(false);
    },
  );
});

describe('isGateWedged', () => {
  it('is not wedged when nobody holds the gate', () => {
    expect(isGateWedged(null, 1_000_000, 1000)).toBe(false);
  });

  it('is not wedged below the threshold', () => {
    expect(isGateWedged({ holderId: 1, heldSinceMs: 0 }, 999, 1000)).toBe(false);
  });

  it('is wedged at and beyond the threshold', () => {
    expect(isGateWedged({ holderId: 1, heldSinceMs: 0 }, 1000, 1000)).toBe(true);
    expect(isGateWedged({ holderId: 1, heldSinceMs: 0 }, 5000, 1000)).toBe(true);
  });
});
