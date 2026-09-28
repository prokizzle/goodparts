import {
  MERGE_CLAIM_CONSUMED_PROOF_MS,
  claimNotFoundProvesConsumed,
  classifyClaimFailure,
  combineClaimOutcomes,
  decideClaimNotice,
  handsOverBeforeLoad,
  isGateWedged,
  outcomeForFailure,
  provesMergeCommitted,
  reloadOwedAfter,
  shouldReportClaimFailure,
  type ClaimNoticeStep,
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

  it.each(['claim_not_found', 'not_anonymous', 'cannot_claim_self'] as const)(
    'marks %s as a repeat when this process already saw the token settle',
    (failure) => {
      // The clear did not persist, so the same token came back and was refused again.
      expect(outcomeForFailure(failure, { settledBefore: true })).toStrictEqual({
        kind: 'spent',
        reason: failure,
        repeat: true,
      });
      expect(outcomeForFailure(failure, { settledBefore: false })).toStrictEqual({
        kind: 'spent',
        reason: failure,
      });
    },
  );

  it('marks claim_not_found as consumed when the client proved it could not have expired', () => {
    expect(outcomeForFailure('claim_not_found', { consumed: true })).toStrictEqual({
      kind: 'spent',
      reason: 'claim_not_found',
      consumed: true,
    });
    expect(outcomeForFailure('claim_not_found', { settledBefore: true, consumed: true })).toStrictEqual({
      kind: 'spent',
      reason: 'claim_not_found',
      repeat: true,
      consumed: true,
    });
    expect(outcomeForFailure('claim_not_found', { consumed: false })).toStrictEqual({
      kind: 'spent',
      reason: 'claim_not_found',
    });
  });

  it.each(['not_anonymous', 'cannot_claim_self'] as const)(
    'never marks %s as consumed, which proves nothing about a use',
    (failure) => {
      expect(outcomeForFailure(failure, { consumed: true })).toStrictEqual({
        kind: 'spent',
        reason: failure,
      });
    },
  );

  it.each(['aborted', 'session_mismatch', 'session_moved', 'error'] as const)(
    'never marks a kept %s as a repeat or consumed',
    (failure) => {
      expect(outcomeForFailure(failure, { settledBefore: true, consumed: true })).toStrictEqual({
        kind: 'kept',
        reason: failure,
      });
    },
  );
});

describe('claimNotFoundProvesConsumed', () => {
  const minted = 1_000_000;

  it('proves nothing for a token this process did not mint', () => {
    expect(claimNotFoundProvesConsumed(undefined, minted)).toBe(false);
  });

  it('proves a use while the claim is too young to have expired', () => {
    expect(claimNotFoundProvesConsumed(minted, minted)).toBe(true);
    expect(claimNotFoundProvesConsumed(minted, minted + 60_000)).toBe(true);
    expect(claimNotFoundProvesConsumed(minted, minted + MERGE_CLAIM_CONSUMED_PROOF_MS - 1)).toBe(true);
  });

  it('proves nothing from the proof window on, which stays inside the server lifetime', () => {
    expect(MERGE_CLAIM_CONSUMED_PROOF_MS).toBeLessThan(60 * 60_000);
    expect(claimNotFoundProvesConsumed(minted, minted + MERGE_CLAIM_CONSUMED_PROOF_MS)).toBe(false);
    expect(claimNotFoundProvesConsumed(minted, minted + 2 * 60 * 60_000)).toBe(false);
  });

  it('proves nothing when the clock went backwards', () => {
    expect(claimNotFoundProvesConsumed(minted, minted - 1)).toBe(false);
  });
});

describe('reloadOwedAfter', () => {
  it('owes a reload after a merge', () => {
    expect(reloadOwedAfter({ kind: 'merged' })).toBe(true);
  });

  it('owes a reload when any claim in a multi-claim result merged', () => {
    expect(
      reloadOwedAfter({
        kind: 'held',
        reason: 'destination',
        outcomes: [{ kind: 'merged' }, { kind: 'held', reason: 'destination' }],
      }),
    ).toBe(true);
  });

  it('owes a reload after claim_not_found, which may be an earlier attempt that committed', () => {
    expect(reloadOwedAfter({ kind: 'spent', reason: 'claim_not_found' })).toBe(true);
  });

  it('still owes a reload after a repeated claim_not_found', () => {
    expect(reloadOwedAfter({ kind: 'spent', reason: 'claim_not_found', repeat: true })).toBe(true);
  });

  it('owes a reload after a claim_not_found proven consumed, whose rows did move', () => {
    expect(reloadOwedAfter({ kind: 'spent', reason: 'claim_not_found', consumed: true })).toBe(true);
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

describe('handsOverBeforeLoad', () => {
  const outcomes: PendingClaimOutcome[] = [
    { kind: 'busy' },
    { kind: 'none' },
    { kind: 'merged' },
    { kind: 'held', reason: 'destination' },
    { kind: 'held', reason: 'destination-unknown' },
    { kind: 'kept', reason: 'error' },
    { kind: 'kept', reason: 'aborted' },
    { kind: 'spent', reason: 'claim_not_found' },
    { kind: 'spent', reason: 'claim_not_found', repeat: true },
    { kind: 'spent', reason: 'claim_not_found', consumed: true },
    { kind: 'spent', reason: 'not_anonymous' },
    { kind: 'spent', reason: 'not_anonymous', repeat: true },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ];

  it('hands over an outcome that owes a reload', () => {
    expect(handsOverBeforeLoad({ kind: 'merged' })).toBe(true);
    expect(handsOverBeforeLoad({ kind: 'spent', reason: 'claim_not_found' })).toBe(true);
  });

  it('hands over a not_anonymous, whose notice is due at once', () => {
    expect(handsOverBeforeLoad({ kind: 'spent', reason: 'not_anonymous' })).toBe(true);
  });

  it.each<PendingClaimOutcome>([
    { kind: 'busy' },
    { kind: 'none' },
    { kind: 'kept', reason: 'error' },
    { kind: 'spent', reason: 'not_anonymous', repeat: true },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ])('leaves %o to the hand-over after the load', (outcome) => {
    expect(handsOverBeforeLoad(outcome)).toBe(false);
  });

  it.each(outcomes)(
    'agrees with the reload and notice rules on %o, so nothing either would act on waits for the load',
    (outcome) => {
      const publishesAtOnce =
        decideClaimNotice(null, { uid: 'user-b', outcome, fresh: true, loadLanded: false }).publish !==
        null;
      expect(handsOverBeforeLoad(outcome)).toBe(reloadOwedAfter(outcome) || publishesAtOnce);
    },
  );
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

describe('decideClaimNotice', () => {
  const notFound: PendingClaimOutcome = { kind: 'spent', reason: 'claim_not_found' };
  const notAnonymous: PendingClaimOutcome = { kind: 'spent', reason: 'not_anonymous' };
  const owedForB = { uid: 'user-b' };

  function step(
    outcome: PendingClaimOutcome,
    loadLanded: boolean | null,
    extra: Partial<ClaimNoticeStep> = {},
  ): ClaimNoticeStep {
    return { uid: 'user-b', outcome, fresh: true, loadLanded, ...extra };
  }

  it.each([null, false, true])(
    'shows not_anonymous at once, whatever the load did (%s)',
    (loadLanded) => {
      // Nothing moved and no reload is owed, so there is nothing left to wait for.
      expect(decideClaimNotice(null, step(notAnonymous, loadLanded))).toEqual({
        owed: null,
        publish: 'not_anonymous',
      });
    },
  );

  it('shows claim_not_found once its reload lands, and owes nothing after', () => {
    expect(decideClaimNotice(null, step(notFound, true))).toEqual({
      owed: null,
      publish: 'claim_not_found',
    });
  });

  it.each([false, null])(
    'owes claim_not_found, without showing it, while its reload has not landed (%s)',
    (loadLanded) => {
      expect(decideClaimNotice(null, step(notFound, loadLanded))).toEqual({
        owed: owedForB,
        publish: null,
      });
    },
  );

  it('shows an owed notice when a later step for the same account lands, whatever it redeemed', () => {
    // The follow-up's redeem finds no token, because the spent one was cleared.
    expect(decideClaimNotice(owedForB, step({ kind: 'none' }, true))).toEqual({
      owed: null,
      publish: 'claim_not_found',
    });
  });

  it.each([false, null])('keeps an owed notice through a step that did not land (%s)', (loadLanded) => {
    expect(decideClaimNotice(owedForB, step({ kind: 'none' }, loadLanded))).toEqual({
      owed: owedForB,
      publish: null,
    });
  });

  it('drops an owed notice for another account, even when this step landed', () => {
    expect(decideClaimNotice({ uid: 'user-c' }, step({ kind: 'none' }, true))).toEqual({
      owed: null,
      publish: null,
    });
  });

  it('never records an outcome it has already been given', () => {
    // The bootstrap hands the same outcome over before and after its load.
    expect(decideClaimNotice(null, step(notFound, true, { fresh: false }))).toEqual({
      owed: null,
      publish: null,
    });
    expect(decideClaimNotice(null, step(notAnonymous, null, { fresh: false }))).toEqual({
      owed: null,
      publish: null,
    });
  });

  it('never records a repeat of a token already seen spent', () => {
    expect(decideClaimNotice(null, step({ ...notFound, repeat: true }, true))).toEqual({
      owed: null,
      publish: null,
    });
    expect(decideClaimNotice(null, step({ ...notAnonymous, repeat: true }, null))).toEqual({
      owed: null,
      publish: null,
    });
  });

  it('never records a claim_not_found proven consumed, whose rows moved', () => {
    // The response to an earlier, committed redemption was lost: the entries are on screen.
    expect(decideClaimNotice(null, step({ ...notFound, consumed: true }, true))).toEqual({
      owed: null,
      publish: null,
    });
    expect(decideClaimNotice(null, step({ ...notFound, consumed: true }, false))).toEqual({
      owed: null,
      publish: null,
    });
  });

  it('still settles a notice already owed on a step proven consumed', () => {
    expect(decideClaimNotice(owedForB, step({ ...notFound, consumed: true }, true))).toEqual({
      owed: null,
      publish: 'claim_not_found',
    });
  });

  it('still settles a notice already owed on a step that is not fresh or is a repeat', () => {
    expect(decideClaimNotice(owedForB, step(notFound, true, { fresh: false }))).toEqual({
      owed: null,
      publish: 'claim_not_found',
    });
    expect(decideClaimNotice(owedForB, step({ ...notFound, repeat: true }, true))).toEqual({
      owed: null,
      publish: 'claim_not_found',
    });
  });

  it.each<PendingClaimOutcome>([
    { kind: 'busy' },
    { kind: 'none' },
    { kind: 'merged' },
    { kind: 'held', reason: 'destination' },
    { kind: 'kept', reason: 'error' },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ])('never records %o', (outcome) => {
    expect(decideClaimNotice(null, step(outcome, true))).toEqual({ owed: null, publish: null });
    expect(decideClaimNotice(null, step(outcome, false))).toEqual({ owed: null, publish: null });
  });

  it('shows not_anonymous over an owed claim_not_found, keeping that one until its reload lands', () => {
    expect(decideClaimNotice(owedForB, step(notAnonymous, false))).toEqual({
      owed: owedForB,
      publish: 'not_anonymous',
    });
    expect(decideClaimNotice(owedForB, step(notAnonymous, true))).toEqual({
      owed: null,
      publish: 'not_anonymous',
    });
  });
});

describe('provesMergeCommitted (GOO-526)', () => {
  const table: Array<[PendingClaimOutcome, boolean]> = [
    [{ kind: 'merged' }, true],
    [{ kind: 'spent', reason: 'claim_not_found', consumed: true }, true],
    [{ kind: 'spent', reason: 'claim_not_found', repeat: true, consumed: true }, true],
    [{ kind: 'kept', reason: 'error', outcomes: [{ kind: 'none' }, { kind: 'spent', reason: 'claim_not_found', consumed: true }] }, true],
    [{ kind: 'spent', reason: 'claim_not_found' }, false],
    [{ kind: 'spent', reason: 'claim_not_found', repeat: true }, false],
    [{ kind: 'spent', reason: 'not_anonymous' }, false],
    [{ kind: 'spent', reason: 'not_anonymous', repeat: true }, false],
    [{ kind: 'spent', reason: 'not_anonymous', consumed: true }, false],
    [{ kind: 'spent', reason: 'cannot_claim_self' }, false],
    [{ kind: 'spent', reason: 'cannot_claim_self', consumed: true }, false],
    [{ kind: 'busy' }, false],
    [{ kind: 'none' }, false],
    [{ kind: 'held', reason: 'destination' }, false],
    [{ kind: 'held', reason: 'destination-unknown' }, false],
    [{ kind: 'held', reason: 'not-permanent' }, false],
    [{ kind: 'held', reason: 'session-moved' }, false],
    [{ kind: 'kept', reason: 'aborted' }, false],
    [{ kind: 'kept', reason: 'session_mismatch' }, false],
    [{ kind: 'kept', reason: 'session_moved' }, false],
    [{ kind: 'kept', reason: 'error' }, false],
  ];

  it.each(table)('reads %o as proving a commit: %s', (outcome, proves) => {
    expect(provesMergeCommitted(outcome)).toBe(proves);
  });

  const failures: ClaimRpcFailure[] = [
    'aborted',
    'session_mismatch',
    'claim_not_found',
    'not_anonymous',
    'cannot_claim_self',
    'session_moved',
    'error',
  ];

  it.each(failures)('proves a commit from a %s refusal only when it is a claim_not_found proven consumed', (failure) => {
    expect(provesMergeCommitted(outcomeForFailure(failure, { consumed: true }))).toBe(
      failure === 'claim_not_found',
    );
    expect(provesMergeCommitted(outcomeForFailure(failure, { consumed: false }))).toBe(false);
    expect(provesMergeCommitted(outcomeForFailure(failure, { settledBefore: true }))).toBe(false);
  });

  it('is stricter than reloadOwedAfter: an unproven claim_not_found reloads but moves no take', () => {
    // A reload after an expired claim costs one refresh; moving takes after one could put them in an
    // account the anonymous journal never reached.
    const unproven: PendingClaimOutcome = { kind: 'spent', reason: 'claim_not_found' };

    expect(reloadOwedAfter(unproven)).toBe(true);
    expect(provesMergeCommitted(unproven)).toBe(false);
  });

  it.each(table.filter(([, proves]) => proves))(
    'owes a reload after %o, which it proves committed',
    (outcome) => {
      expect(reloadOwedAfter(outcome)).toBe(true);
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

describe('combineClaimOutcomes', () => {
  const kept = { kind: 'kept', reason: 'error' } as const;
  const spent = { kind: 'spent', reason: 'claim_not_found' } as const;
  const merged = { kind: 'merged' } as const;
  const held = { kind: 'held', reason: 'destination' } as const;
  const none = { kind: 'none' } as const;

  it('is none for an empty pass', () => {
    expect(combineClaimOutcomes([])).toEqual(none);
  });

  it('ranks kept over spent over merged over held over none', () => {
    expect(combineClaimOutcomes([merged, kept, spent])).toBe(kept);
    expect(combineClaimOutcomes([merged, held, spent])).toBe(spent);
    expect(combineClaimOutcomes([held, merged])).toBe(merged);
    expect(combineClaimOutcomes([none, held])).toBe(held);
  });

  it('keeps the first of two outcomes of the same kind', () => {
    const later = { kind: 'held', reason: 'not-permanent' } as const;
    expect(combineClaimOutcomes([held, later])).toBe(held);
  });

  it('passes a busy outcome through at the lowest rank', () => {
    expect(combineClaimOutcomes([{ kind: 'busy' }])).toEqual({ kind: 'busy' });
    expect(combineClaimOutcomes([{ kind: 'busy' }, none])).toEqual(none);
  });
});
