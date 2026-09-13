import { authSessionTransition } from '../authSessionSync';

describe('authSessionTransition', () => {
  it('does nothing when the session is still the same account', () => {
    // TOKEN_REFRESHED, and USER_UPDATED after linkIdentity, which keeps the uid and the rows.
    // Treating these as a switch would discard valid loads on every token refresh.
    expect(authSessionTransition('user-a', 'user-a')).toEqual({ kind: 'none' });
  });

  it('does nothing when there is no session and the store holds none', () => {
    expect(authSessionTransition(null, null)).toEqual({ kind: 'none' });
  });

  it('adopts a different account and clears the previous one', () => {
    // The sign-in swap. Clearing here, at the swap, is what stops a failed first load from
    // leaving the previous account's journal on screen under the new uid.
    expect(authSessionTransition('user-a', 'user-b')).toEqual({ kind: 'adopt', uid: 'user-b', clear: true });
  });

  it('adopts the first session at launch without clearing', () => {
    // Nothing belongs to any account yet, and clearing would drop the pending transcription
    // cards that launch is in the middle of restoring.
    expect(authSessionTransition(null, 'user-a')).toEqual({ kind: 'adopt', uid: 'user-a', clear: false });
  });

  it('signs out when the session disappears', () => {
    expect(authSessionTransition('user-a', null)).toEqual({ kind: 'signed-out' });
  });
});
