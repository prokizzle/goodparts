import { classifyClaimFailure, outcomeForFailure, type ClaimRpcFailure } from '../mergeClaimOutcome';
import {
  SPENT_CLAIM_FAILURES,
  isSpentClaimFailure,
  newlySpentReason,
  spentClaimFailureIn,
} from '../mergeClaimSpentPolicy';

const KEPT: readonly ClaimRpcFailure[] = ['aborted', 'session_mismatch', 'session_moved', 'error'];

describe('isSpentClaimFailure', () => {
  it.each(SPENT_CLAIM_FAILURES)('counts %s as spent', (failure) => {
    expect(isSpentClaimFailure(failure)).toBe(true);
  });

  it.each(KEPT)('does not count %s as spent', (failure) => {
    expect(isSpentClaimFailure(failure)).toBe(false);
  });
});

describe('spentClaimFailureIn', () => {
  it.each(SPENT_CLAIM_FAILURES)('finds %s inside a server message', (code) => {
    expect(spentClaimFailureIn(`P0001: ${code}`)).toBe(code);
  });

  it('finds nothing in a message without a spent code', () => {
    expect(spentClaimFailureIn('session_mismatch')).toBeUndefined();
    expect(spentClaimFailureIn('')).toBeUndefined();
  });

  it('takes the first code in list order when a message names several', () => {
    expect(spentClaimFailureIn('cannot_claim_self after not_anonymous')).toBe('not_anonymous');
  });
});

describe('newlySpentReason', () => {
  it.each(SPENT_CLAIM_FAILURES)('names a fresh %s outcome', (reason) => {
    expect(newlySpentReason({ kind: 'spent', reason }, true)).toBe(reason);
  });

  it('ignores an outcome the notice has already seen', () => {
    expect(newlySpentReason({ kind: 'spent', reason: 'claim_not_found' }, false)).toBeNull();
  });

  it('ignores a repeat and a claim proven consumed', () => {
    expect(newlySpentReason({ kind: 'spent', reason: 'not_anonymous', repeat: true }, true)).toBeNull();
    expect(newlySpentReason({ kind: 'spent', reason: 'claim_not_found', consumed: true }, true)).toBeNull();
  });

  it('ignores outcomes that are not spent', () => {
    expect(newlySpentReason({ kind: 'merged' }, true)).toBeNull();
    expect(newlySpentReason({ kind: 'kept', reason: 'error' }, true)).toBeNull();
  });
});

describe('one classification for the RPC error and the outcome', () => {
  // The point of the shared list: a code the error handling recognises is exactly a code the
  // outcome mapping clears, and nothing else is.
  it.each(SPENT_CLAIM_FAILURES)('classifies and maps %s as spent', (code) => {
    const failure = classifyClaimFailure({ message: code }, { aborted: false, sessionMoved: false });
    expect(failure).toBe(code);
    expect(outcomeForFailure(failure).kind).toBe('spent');
  });

  it.each(KEPT)('maps %s as kept', (failure) => {
    expect(outcomeForFailure(failure).kind).toBe('kept');
  });
});
