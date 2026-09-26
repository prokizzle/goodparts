import { initialVisitAccountEpoch, nextVisitAccountEpoch, type VisitAccountEpoch } from '../visitAccountEpoch';

// A Visit-style screen is keyed on `restarts`: every account transition after the first account
// is seen must advance it, and the store hydrating must not.

const walk = (start: string | null, ...uids: (string | null)[]): VisitAccountEpoch =>
  uids.reduce(nextVisitAccountEpoch, initialVisitAccountEpoch(start));

describe('initialVisitAccountEpoch', () => {
  it('is settled when it opens on an account', () => {
    expect(initialVisitAccountEpoch('u1')).toEqual({ uid: 'u1', restarts: 0, settled: true });
  });

  it('is not settled when it opens before the store has an account', () => {
    expect(initialVisitAccountEpoch(null)).toEqual({ uid: null, restarts: 0, settled: false });
  });
});

describe('nextVisitAccountEpoch', () => {
  it('returns the same object when the uid has not changed', () => {
    const epoch = initialVisitAccountEpoch('u1');
    expect(nextVisitAccountEpoch(epoch, 'u1')).toBe(epoch);
    const unsettled = initialVisitAccountEpoch(null);
    expect(nextVisitAccountEpoch(unsettled, null)).toBe(unsettled);
  });

  it('does not restart for the first account after none: the store hydrating', () => {
    expect(walk(null, 'u1')).toEqual({ uid: 'u1', restarts: 0, settled: true });
  });

  it('restarts for u1 → u2', () => {
    expect(walk('u1', 'u2')).toEqual({ uid: 'u2', restarts: 1, settled: true });
  });

  it('restarts for a sign-out, u1 → null', () => {
    expect(walk('u1', null)).toEqual({ uid: null, restarts: 1, settled: true });
  });

  // The reviewed flaw: the hydration exception used to fire again here.
  it('restarts again for the sign-in after a sign-out, null → u2', () => {
    expect(walk('u1', null, 'u2')).toEqual({ uid: 'u2', restarts: 2, settled: true });
  });

  it('restarts for every transition once hydrated from none', () => {
    expect(walk(null, 'u1', null, 'u2', 'u3')).toEqual({ uid: 'u3', restarts: 3, settled: true });
  });

  it('restarts for signing back in to the same account after a sign-out', () => {
    expect(walk('u1', null, 'u1')).toEqual({ uid: 'u1', restarts: 2, settled: true });
  });
});
