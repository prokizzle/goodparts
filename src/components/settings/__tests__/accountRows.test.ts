import { authRowState, deleteRowState } from '../accountRows';

const SIGNED_IN = { signedIn: true, provider: 'apple' as const, name: 'Nick' };
const SIGNED_OUT = { signedIn: false, provider: null, name: null };
const UNKNOWN = { ...SIGNED_OUT, identityUnknown: true };
const UNVERIFIED_SIGNED_IN = { ...SIGNED_IN, identityUnknown: true };

describe('authRowState', () => {
  it('offers nothing until the account read has answered', () => {
    // The screen's placeholder is SIGNED_OUT, so the row would read "Sign in" to a signed-in
    // user during the first fetch (GOO-525).
    expect(authRowState(SIGNED_OUT, false)).toEqual({
      title: 'Account',
      subtitle: 'Checking…',
      destructive: false,
      action: null,
    });
  });

  it('offers sign-out to a signed-in user, subtitled with the name', () => {
    expect(authRowState(SIGNED_IN, true)).toEqual({
      title: 'Sign out',
      subtitle: 'Nick',
      destructive: true,
      action: 'sign-out',
    });
  });

  it('falls back to the provider, then to no subtitle', () => {
    expect(authRowState({ ...SIGNED_IN, name: null }, true).subtitle).toBe('apple');
    expect(authRowState({ ...SIGNED_IN, name: null, provider: null }, true).subtitle).toBeUndefined();
  });

  it('never reads "Sign in" when the identity could not be verified', () => {
    // A signed-in user whose getUser() failed would otherwise be sent to sign in again, and
    // that fails with copy that is false for their session (defect 24).
    const state = authRowState(UNKNOWN, true);
    expect(state.title).not.toBe('Sign in');
    expect(state).toEqual({
      title: 'Check sign-in',
      subtitle: 'We couldn’t confirm your sign-in. Check your connection and reopen Settings.',
      destructive: false,
      action: null,
    });
  });

  it('still offers sign-out when the local session says linked but the server was unreachable', () => {
    expect(authRowState(UNVERIFIED_SIGNED_IN, true).action).toBe('sign-out');
  });

  it('offers sign-in to an anonymous journal', () => {
    expect(authRowState(SIGNED_OUT, true)).toEqual({
      title: 'Sign in',
      subtitle: 'Save your parts to an account',
      destructive: false,
      action: 'sign-in',
    });
  });
});

describe('deleteRowState', () => {
  it('is not interactive until the account read has answered', () => {
    // Before, a signed-in user could confirm the "you are not signed in" dialog here, and the
    // delete's re-read could then remove the permanent account under that copy (GOO-525).
    expect(deleteRowState(SIGNED_OUT, false, null)).toEqual({
      title: 'Delete My Account and Data',
      subtitle: 'Checking your account…',
      enabled: false,
    });
  });

  it('is not interactive while the delete is blocked, and says why', () => {
    expect(deleteRowState(UNKNOWN, true, 'Cannot verify.')).toEqual({
      title: 'Delete My Data',
      subtitle: 'Cannot verify.',
      enabled: false,
    });
  });

  it('is interactive once resolved and unblocked, titled for the account it will delete', () => {
    expect(deleteRowState(SIGNED_IN, true, null)).toEqual({
      title: 'Delete My Account and Data',
      subtitle: undefined,
      enabled: true,
    });
    expect(deleteRowState(SIGNED_OUT, true, null)).toEqual({
      title: 'Delete My Data',
      subtitle: undefined,
      enabled: true,
    });
  });
});
