import {
  AnonymousDataMergeDeferredError,
  AnonymousDataWouldBeLostError,
  anonymousDataWouldBeLostError,
  anonymousDataWarning,
  mergeClaimFailureWarning,
  mergeDeferredWarning,
  shouldBlockExistingAccountSignIn,
  SignInBusyError,
  SignInSupersededError,
  signInAdmission,
  signInBusyWarning,
} from '../anonymousDataGuard';
import {
  UNBOUND_CLAIM_DESTINATION,
  isPermanentSessionUserFor,
  pendingClaimDecision,
  pendingClaimVerdict,
} from '../pendingClaimRedemption';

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
    expect(anonymousDataWarning(2, 0).message).toContain('Keep journaling on this device, and try signing in again later');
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

  it('carries the consent-waiting count so the screen can name consent only when it applies', () => {
    expect(new AnonymousDataWouldBeLostError(1, 3, 2).consentWaitingTakeCount).toBe(2);
  });

  it('defaults the consent-waiting count to 0 for a caller that has not computed it', () => {
    expect(new AnonymousDataWouldBeLostError(1, 3).consentWaitingTakeCount).toBe(0);
  });

  it('builds the refusal from one data-at-risk value so every sign-in failure carries every count', () => {
    const error = anonymousDataWouldBeLostError({
      entryCount: 2,
      pendingTakeCount: 3,
      consentWaitingTakeCount: 1,
    });

    expect(error).toBeInstanceOf(AnonymousDataWouldBeLostError);
    expect(error.entryCount).toBe(2);
    expect(error.pendingTakeCount).toBe(3);
    expect(error.consentWaitingTakeCount).toBe(1);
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

describe('mergeClaimFailureWarning', () => {
  it('keeps the user-facing title stable across spent outcomes', () => {
    expect(mergeClaimFailureWarning('claim_not_found').title).toBe('Check your earlier entries');
    expect(mergeClaimFailureWarning('not_anonymous').title).toBe('Check your earlier entries');
  });

  it('says claim_not_found could not be confirmed, without claiming why or what is still running', () => {
    // The server answers claim_not_found both for an expired claim and for one an earlier attempt
    // already consumed, and the notice can follow reloads the retry is still making.
    const message = mergeClaimFailureWarning('claim_not_found').message;
    expect(message).toContain('could not confirm');
    expect(message).toContain('contact support from Settings');
    expect(message).not.toMatch(/expired/i);
    expect(message).not.toMatch(/no longer retrying/i);
    expect(message).not.toMatch(/keep trying/i);
  });

  it('says not_anonymous left the entries with another account, and deleted nothing', () => {
    const message = mergeClaimFailureWarning('not_anonymous').message;
    expect(message).toContain('another account with its own sign-in');
    expect(message).toContain('Nothing was deleted');
    expect(message).toContain('contact support from Settings');
    expect(message).not.toMatch(/no longer retrying/i);
    expect(message).not.toMatch(/keep trying/i);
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

  it('asks for permanence proof before an unbound claim is redeemed', () => {
    // Minted before destinations were recorded, a destination write that did not land, or a crash
    // between minting and the switch. Holding it outright would strand the journal for the whole
    // TTL; redeeming it into whatever session is live could move it into an anonymous account the
    // next sign-in abandons, or into the minter itself while its sign-in is still running
    // (GOO-523).
    expect(pendingClaimDecision(UNBOUND_CLAIM_DESTINATION, 'user-c')).toBe('redeem-if-permanent');
  });

  it('holds a claim whose destination cannot be read', () => {
    // Storage returns null for a failed read as well as a missing key. A claim bound to B must not
    // become one any permanent session may take because of a keychain hiccup.
    expect(pendingClaimDecision(null, 'user-c')).toBe('hold-unknown');
  });

  it('never mistakes the unbound marker for an account', () => {
    expect(pendingClaimDecision(UNBOUND_CLAIM_DESTINATION, UNBOUND_CLAIM_DESTINATION)).toBe(
      'redeem-if-permanent',
    );
  });
});

describe('isPermanentSessionUserFor', () => {
  it('is false with no user', () => {
    expect(isPermanentSessionUserFor(null, 'user-b')).toBe(false);
  });

  it('is false for a different account', () => {
    expect(isPermanentSessionUserFor({ id: 'user-c', is_anonymous: false }, 'user-b')).toBe(false);
  });

  it('is false for an anonymous session', () => {
    expect(isPermanentSessionUserFor({ id: 'user-b', is_anonymous: true }, 'user-b')).toBe(false);
  });

  it('is false when the user object does not say', () => {
    expect(isPermanentSessionUserFor({ id: 'user-b' }, 'user-b')).toBe(false);
  });

  it('is true for the expected permanent account', () => {
    expect(isPermanentSessionUserFor({ id: 'user-b', is_anonymous: false }, 'user-b')).toBe(true);
  });
});

describe('pendingClaimVerdict', () => {
  const permanentB = { id: 'user-b', is_anonymous: false };

  it('redeems a bound claim for its destination without reading the session', async () => {
    const readLiveUser = jest.fn(async () => permanentB);
    await expect(pendingClaimVerdict('user-b', 'user-b', readLiveUser)).resolves.toBe('redeem');
    expect(readLiveUser).not.toHaveBeenCalled();
  });

  it('holds a bound claim for any other account without reading the session', async () => {
    const readLiveUser = jest.fn(async () => permanentB);
    await expect(pendingClaimVerdict('user-b', 'user-c', readLiveUser)).resolves.toBe(
      'hold-destination',
    );
    expect(readLiveUser).not.toHaveBeenCalled();
  });

  it('holds a claim whose destination cannot be read, without reading the session', async () => {
    const readLiveUser = jest.fn(async () => permanentB);
    await expect(pendingClaimVerdict(null, 'user-b', readLiveUser)).resolves.toBe('hold-unknown');
    expect(readLiveUser).not.toHaveBeenCalled();
  });

  it('binds an unbound claim to the live session before redeeming, when it is that permanent account', async () => {
    // Bound first, so that if this redemption fails and the user then signs into another permanent
    // account, that account holds the claim rather than taking it on permanence alone.
    await expect(
      pendingClaimVerdict(UNBOUND_CLAIM_DESTINATION, 'user-b', async () => permanentB),
    ).resolves.toBe('redeem-and-bind');
  });

  it('holds an unbound claim while the live session is anonymous', async () => {
    // Mid-sign-in the anonymous session is the account that minted the claim; redeeming there
    // gets cannot_claim_self and clears the token the sign-in is about to use.
    await expect(
      pendingClaimVerdict(UNBOUND_CLAIM_DESTINATION, 'user-a', async () => ({
        id: 'user-a',
        is_anonymous: true,
      })),
    ).resolves.toBe('hold-not-permanent');
  });

  it('holds an unbound claim when the live session is another account, or none', async () => {
    await expect(
      pendingClaimVerdict(UNBOUND_CLAIM_DESTINATION, 'user-c', async () => permanentB),
    ).resolves.toBe('hold-not-permanent');
    await expect(
      pendingClaimVerdict(UNBOUND_CLAIM_DESTINATION, 'user-b', async () => null),
    ).resolves.toBe('hold-not-permanent');
  });

  it('holds an unbound claim when the live session cannot be read', async () => {
    await expect(
      pendingClaimVerdict(UNBOUND_CLAIM_DESTINATION, 'user-b', async () =>
        Promise.reject(new Error('refresh failed')),
      ),
    ).resolves.toBe('hold-not-permanent');
  });
});

describe('SignInBusyError', () => {
  it('is a named Error that carries why it was refused', () => {
    const e = new SignInBusyError('claim');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('SignInBusyError');
    expect(e.reason).toBe('claim');
    expect(new SignInBusyError('sign-in').message).toContain('sign-in');
    expect(e.message).toContain('merge');
  });
});

describe('signInBusyWarning', () => {
  it('blames an earlier sign-in only when that is what is running', () => {
    const warning = signInBusyWarning('sign-in');
    expect(warning.title).toBe('Still finishing up');
    expect(warning.message).toContain('earlier sign-in');
    expect(warning.message).toContain('Nothing has changed');
  });

  it('says the entries are still moving when a merge retry is what is running', () => {
    const warning = signInBusyWarning('claim');
    expect(warning.title).toBe('Still finishing up');
    expect(warning.message).not.toContain('earlier sign-in');
    expect(warning.message).toContain('still being moved');
    expect(warning.message).toContain('Nothing has changed');
  });
});

describe('signInAdmission', () => {
  it('starts when nothing is running', () => {
    expect(signInAdmission(null, 1000, 120_000)).toBe('start');
  });

  it('refuses while another sign-in made progress recently', () => {
    expect(signInAdmission(0, 119_999, 120_000)).toBe('busy');
  });

  it('lets a new sign-in supersede one that has made no progress for the stale window', () => {
    // A request that never answers must not refuse every later sign-in until the app is killed.
    expect(signInAdmission(0, 120_000, 120_000)).toBe('supersede');
  });

  it('measures from the last progress, so a long but working flow is not superseded', () => {
    // Started ten minutes ago (a slow 2FA sheet, then a long redeem), last step a minute ago.
    expect(signInAdmission(540_000, 600_000, 120_000)).toBe('busy');
  });
});

describe('SignInSupersededError', () => {
  it('is a named Error the sign-in screen can ignore', () => {
    const e = new SignInSupersededError();
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('SignInSupersededError');
  });
});


describe('consent-specific copy in anonymousDataWarning', () => {
  // pendingTakeCount is the WHOLE durable queue — ordinary transcribing takes, offline ones,
  // failed ones, and jobs owned by another account are all counted there. Only
  // consentWaitingTakeCount says a consent-waiting take is actually the reason, so only it may
  // steer the user at the consent card and its inline switch (GOO-676, GOO-918).

  it('names the consent card when a take is actually waiting for consent', () => {
    const message = anonymousDataWarning(0, 1, 1).message;
    expect(message).toContain('1 recording is waiting');
    expect(message).toContain('Saved on this phone, not sent');
    expect(message).toContain('Store and analyse your journal in the cloud');
    expect(message).not.toContain('Review cloud transcription');
    expect(message).toContain('Journal');
  });

  it('pluralizes for more than one consent-waiting take', () => {
    expect(anonymousDataWarning(0, 2, 2).message).toContain('2 recordings are waiting');
  });

  it('keeps the previous, generic wording for an ordinary pending (transcribing) take', () => {
    // pendingTakeCount > 0 but nothing is parked on consent: no card to point at.
    const message = anonymousDataWarning(0, 1, 0).message;
    expect(message).not.toContain('Saved on this phone, not sent');
    expect(message).not.toContain('Store and analyse');
    expect(message).not.toContain('waiting');
  });

  it('keeps the generic wording for a failed take, which needs Retry rather than consent', () => {
    const message = anonymousDataWarning(0, 1, 0).message;
    expect(message).not.toContain('turn on');
  });

  it('keeps the generic wording for a take owned by another account, which may not even render', () => {
    // Same shape at this layer as the ordinary/failed cases: pendingTakeCount counts it,
    // consentWaitingTakeCount does not, because granting consent here would not surface it.
    const message = anonymousDataWarning(0, 1, 0).message;
    expect(message).not.toContain('Saved on this phone, not sent');
  });

  it('defaults to the generic wording when no consent-waiting count is passed at all', () => {
    expect(anonymousDataWarning(0, 1).message).not.toContain('Saved on this phone, not sent');
  });
});

it('explains that a live or saving take must finish before sign-in', () => {
  const error = new SignInBusyError('recording');
  expect(error.message).toContain('recording');
  const copy = signInBusyWarning(error.reason);
  expect(copy.title).toBe('Finish your recording first');
  expect(copy.message).toContain('wait for it to save');
  expect(copy.message).toContain('account has not changed');
});

describe('anonymousDataWarning does not contradict itself (GOO-525)', () => {
  it('says the entries belong to no account, and never sends the user to an account they "belong to"', () => {
    const { message } = anonymousDataWarning(3, 0);
    expect(message).toContain('not part of an account yet');
    expect(message).not.toMatch(/already belong/);
    expect(message).toContain('try signing in again later');
  });
});
