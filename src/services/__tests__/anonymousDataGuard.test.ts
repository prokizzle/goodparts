import {
  AnonymousDataMergeDeferredError,
  AnonymousDataWouldBeLostError,
  anonymousDataWarning,
  mergeDeferredWarning,
  shouldBlockExistingAccountSignIn,
  pendingClaimDecision,
} from '../anonymousDataGuard';

describe('shouldBlockExistingAccountSignIn', () => {
  it('allows the sign-in when the anonymous session holds nothing', () => {
    expect(shouldBlockExistingAccountSignIn(0, 0)).toBe(false);
  });

  it('blocks when a single entry would be stranded', () => {
    expect(shouldBlockExistingAccountSignIn(1, 0)).toBe(true);
  });

  it('blocks when many entries would be stranded', () => {
    expect(shouldBlockExistingAccountSignIn(42, 0)).toBe(true);
  });

  it('blocks when the count could not be read at all', () => {
    // The asymmetry is the point: a wrong block costs one dialog, a wrong
    // allow costs the user's journal. Never proceed on "I don't know".
    expect(shouldBlockExistingAccountSignIn(null, 0)).toBe(true);
  });
});

describe('anonymousDataWarning', () => {
  it('leads with the reassurance, because the user was just stopped mid-action', () => {
    expect(anonymousDataWarning(3, 0).title).toBe('Your entries are still here');
  });

  it('says plainly that nothing was lost', () => {
    expect(anonymousDataWarning(3, 0).message).toContain('Nothing has been lost');
  });

  it('uses the singular for exactly one entry', () => {
    expect(anonymousDataWarning(1, 0).message).toContain('1 entry saved on this device is');
  });

  it('uses the plural for several entries', () => {
    expect(anonymousDataWarning(4, 0).message).toContain('4 entries saved on this device are');
  });

  it('avoids naming a number it could not read', () => {
    const message = anonymousDataWarning(null, 0).message;
    expect(message).toContain('Entries saved on this device are');
    expect(message).not.toMatch(/\d/);
  });

  it('tells the user what to do instead of only what failed', () => {
    expect(anonymousDataWarning(2, 0).message).toContain('sign in on the account');
  });
});

describe('AnonymousDataWouldBeLostError', () => {
  it('carries the count so the screen can render the right copy', () => {
    expect(new AnonymousDataWouldBeLostError(7, 0).entryCount).toBe(7);
  });

  it('carries an unknown count as null rather than zero', () => {
    // Zero would read as "nothing to lose", which is the opposite of why it threw.
    expect(new AnonymousDataWouldBeLostError(null, 0).entryCount).toBeNull();
  });

  it('is identifiable by instanceof after crossing the service boundary', () => {
    const thrown: unknown = new AnonymousDataWouldBeLostError(1, 0);
    expect(thrown instanceof AnonymousDataWouldBeLostError).toBe(true);
    expect(thrown instanceof Error).toBe(true);
  });

  it('names itself, so a Sentry report is not an anonymous "Error"', () => {
    expect(new AnonymousDataWouldBeLostError(1, 0).name).toBe('AnonymousDataWouldBeLostError');
  });
});

describe('queued takes count as data worth protecting', () => {
  // A take that has not become an entry yet is invisible to the server-side count,
  // and is the MORE fragile half: its WAV is on disk and its job carries the uid
  // that recorded it, so a session switch makes it permanently undrainable.
  it('blocks when the server has nothing but a take is still queued', () => {
    expect(shouldBlockExistingAccountSignIn(0, 1)).toBe(true);
  });

  it('still allows the sign-in when there is genuinely nothing on either side', () => {
    expect(shouldBlockExistingAccountSignIn(0, 0)).toBe(false);
  });

  it('counts a queued take toward what the user is told is at stake', () => {
    expect(anonymousDataWarning(2, 1).message).toContain('3 entries saved on this device are');
  });

  it('describes a lone queued take in the singular', () => {
    expect(anonymousDataWarning(0, 1).message).toContain('1 entry saved on this device is');
  });

  it('keeps the unknown wording when the server count could not be read', () => {
    // Adding a known take to an unknown total would invent a number.
    expect(anonymousDataWarning(null, 2).message).toContain('Entries saved on this device are');
  });

  it('carries both counts on the error for the screen to render', () => {
    const error = new AnonymousDataWouldBeLostError(2, 3);
    expect(error.entryCount).toBe(2);
    expect(error.pendingTakeCount).toBe(3);
  });
});

describe('an unreadable durable queue is unknown, not empty', () => {
  // readPersistedJobs degrades to [] on a storage or parse failure, so a length of
  // zero cannot tell an empty device from one whose queue could not be read. Only
  // the null distinguishes them, and only blocking is safe.
  it('blocks when the queue could not be read, even with no entries on the server', () => {
    expect(shouldBlockExistingAccountSignIn(0, null)).toBe(true);
  });

  it('blocks on an unreadable queue even when the server count is known and zero', () => {
    expect(shouldBlockExistingAccountSignIn(0, null)).toBe(true);
    expect(shouldBlockExistingAccountSignIn(null, null)).toBe(true);
  });

  it('refuses to invent a total when the queue is unreadable', () => {
    const message = anonymousDataWarning(3, null).message;
    expect(message).toContain('Entries saved on this device are');
    expect(message).not.toMatch(/\d/);
  });

  it('carries the unreadable queue as null on the error', () => {
    expect(new AnonymousDataWouldBeLostError(0, null).pendingTakeCount).toBeNull();
  });
});

describe('AnonymousDataMergeDeferredError', () => {
  it('is its own type, because it is neither success nor failure', () => {
    const error = new AnonymousDataMergeDeferredError();
    expect(error instanceof AnonymousDataMergeDeferredError).toBe(true);
    expect(error instanceof AnonymousDataWouldBeLostError).toBe(false);
  });

  it('names itself so a Sentry report is not an anonymous "Error"', () => {
    expect(new AnonymousDataMergeDeferredError().name).toBe('AnonymousDataMergeDeferredError');
  });
});

describe('mergeDeferredWarning', () => {
  it('confirms the sign-in worked rather than reporting a failure', () => {
    // The session HAS switched. "Sign-in failed" would be false, and would invite a
    // retry of the wrong thing.
    expect(mergeDeferredWarning().title).toBe('You are signed in');
  });

  it('explains why the journal looks empty', () => {
    expect(mergeDeferredWarning().message).toContain('not in your journal right now');
  });

  it('says plainly that nothing was lost', () => {
    expect(mergeDeferredWarning().message).toContain('Nothing has been lost');
  });

  it('promises the retry rather than leaving the user to act', () => {
    expect(mergeDeferredWarning().message).toContain('keep trying');
  });
});

describe('pendingClaimDecision', () => {
  it('lets the recorded destination redeem its claim', () => {
    expect(pendingClaimDecision('user-b', 'user-b')).toBe('redeem');
  });

  it('holds a claim for a different account than the one it was minted to move into', () => {
    // B signed in, B's redemption was refused because the session had already moved to C, and
    // C's bootstrap is now looking at the pending token. Redeeming would move A's journal into C.
    expect(pendingClaimDecision('user-b', 'user-c')).toBe('hold');
  });

  it('holds when there is no session to compare against', () => {
    expect(pendingClaimDecision('user-b', null)).toBe('hold');
  });

  it('keeps the previous behaviour for a claim with no recorded destination', () => {
    // Minted before destinations were recorded, or the destination write did not land. Holding
    // it would strand the journal for the claim's whole TTL.
    expect(pendingClaimDecision(null, 'user-c')).toBe('redeem');
    expect(pendingClaimDecision(null, null)).toBe('redeem');
  });
});
