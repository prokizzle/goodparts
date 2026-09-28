import { authSessionTransition } from '../authSessionSync';

describe('authSessionTransition', () => {
  it('does nothing when the session is still the same account', () => {
    // TOKEN_REFRESHED, and USER_UPDATED after linkIdentity, which keeps the uid and the rows.
    // Treating these as a switch would discard valid loads on every token refresh.
    expect(authSessionTransition('user-a', 'user-a', 'TOKEN_REFRESHED')).toEqual({ kind: 'none' });
  });

  it('does nothing when there is no session and the store holds none', () => {
    expect(authSessionTransition(null, null, 'INITIAL_SESSION')).toEqual({ kind: 'none' });
  });

  it('adopts a different account and clears the previous one', () => {
    // The sign-in swap. Clearing here, at the swap, is what stops a failed first load from
    // leaving the previous account's journal on screen under the new uid.
    expect(authSessionTransition('user-a', 'user-b', 'SIGNED_IN')).toEqual({
      kind: 'adopt', uid: 'user-b', clear: true, isAnonymous: false, aliasPrevious: false,
    });
  });

  it('marks only an anonymous-to-permanent account switch for PostHog aliasing', () => {
    expect(authSessionTransition('anon-a', 'user-b', 'SIGNED_IN', true, false)).toEqual({
      kind: 'adopt', uid: 'user-b', clear: true, isAnonymous: false, aliasPrevious: true,
    });
    expect(authSessionTransition('user-a', 'user-b', 'SIGNED_IN', false, false)).toEqual({
      kind: 'adopt', uid: 'user-b', clear: true, isAnonymous: false, aliasPrevious: false,
    });
    expect(authSessionTransition('anon-a', 'anon-b', 'SIGNED_IN', true, true)).toEqual({
      kind: 'adopt', uid: 'anon-b', clear: true, isAnonymous: true, aliasPrevious: false,
    });
  });

  it('updates anonymity when identity is linked without changing uid', () => {
    expect(authSessionTransition('anon-a', 'anon-a', 'USER_UPDATED', true, false)).toEqual({
      kind: 'update-anonymous', isAnonymous: false,
    });
  });

  it('adopts the first session at launch without clearing', () => {
    // Nothing belongs to any account yet, and clearing would drop the pending transcription
    // cards that launch is in the middle of restoring.
    expect(authSessionTransition(null, 'user-a', 'SIGNED_IN')).toEqual({
      kind: 'adopt', uid: 'user-a', clear: false, isAnonymous: false, aliasPrevious: false,
    });
  });

  it('aliases the SDK anonymous identity when bootstrapping a fresh anonymous session', () => {
    expect(authSessionTransition(null, 'anon-a', 'SIGNED_IN', false, true)).toEqual({
      kind: 'adopt', uid: 'anon-a', clear: false, isAnonymous: true, aliasPrevious: true,
    });
  });

  it('signs out when the session disappears', () => {
    expect(authSessionTransition('user-a', null, 'SIGNED_OUT')).toEqual({ kind: 'signed-out' });
  });

  it('signs out when an event other than SIGNED_OUT reports no session', () => {
    // INITIAL_SESSION with nothing persisted while the store still holds an account: the account
    // is gone whatever the event is called.
    expect(authSessionTransition('user-a', null, 'INITIAL_SESSION')).toEqual({ kind: 'signed-out' });
  });

  it('records a sign-out even when the store already holds no account', () => {
    // Launch: the store is still null while a bootstrap reads a persisted session. Without a
    // transition here the epoch never moves, and that bootstrap reinstates the gone account.
    expect(authSessionTransition(null, null, 'SIGNED_OUT')).toEqual({ kind: 'signed-out' });
  });
});
