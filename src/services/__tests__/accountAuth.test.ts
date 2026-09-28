import type { User } from '@supabase/supabase-js';

// accountAuth is a pure mapping over the Supabase session; the native/Supabase
// side effects live behind ../../supabase/auth, mocked here. USE_SUPABASE is a
// module-load constant, so each case re-imports with the flag it needs.

interface AuthMocks {
  currentUser: jest.Mock;
  sessionUser: jest.Mock;
  nativeSignIn: jest.Mock;
  nativeSignOut: jest.Mock;
  deleteAccount: jest.Mock;
  AccountSessionChangedError: new () => Error;
}

function load(useSupabase: boolean): { mod: typeof import('../accountAuth'); auth: AuthMocks } {
  let mod!: typeof import('../accountAuth');
  const auth: AuthMocks = {
    currentUser: jest.fn(),
    sessionUser: jest.fn(),
    nativeSignIn: jest.fn(),
    nativeSignOut: jest.fn(),
    deleteAccount: jest.fn(),
    AccountSessionChangedError: class AccountSessionChangedError extends Error {},
  };
  jest.isolateModules(() => {
    jest.doMock('../../supabase/config', () => ({ USE_SUPABASE: useSupabase }));
    jest.doMock('../../supabase/auth', () => ({
      ...auth,
      AuthCancelledError: class AuthCancelledError extends Error {},
      AccountSessionChangedError: auth.AccountSessionChangedError,
    }));
    mod = require('../accountAuth');
  });
  return { mod, auth };
}

function mkUser(partial: Partial<User>): User {
  return partial as unknown as User;
}

describe('deriveAccount', () => {
  const { mod } = load(true);

  it('is signed out for a null user', () => {
    expect(mod.deriveAccount(null)).toEqual(mod.SIGNED_OUT);
  });

  it('is signed out for the anonymous session', () => {
    expect(mod.deriveAccount(mkUser({ is_anonymous: true, identities: [{ provider: 'apple' }] as never }))).toEqual({
      ...mod.SIGNED_OUT,
      anonymous: true,
    });
  });

  it('maps an Apple identity with a full_name', () => {
    const user = mkUser({
      identities: [{ provider: 'apple' }] as never,
      user_metadata: { full_name: 'Nick Prokesch' },
    });
    expect(mod.deriveAccount(user)).toEqual({ signedIn: true, provider: 'apple', name: 'Nick Prokesch' });
  });

  it('falls back to the name field and trims it', () => {
    const user = mkUser({
      identities: [{ provider: 'google' }] as never,
      user_metadata: { full_name: '   ', name: '  Jane  ' },
    });
    expect(mod.deriveAccount(user)).toEqual({ signedIn: true, provider: 'google', name: 'Jane' });
  });

  it('ignores a non-string full_name and reads app_metadata provider when no identity matches', () => {
    const user = mkUser({
      app_metadata: { provider: 'google' },
      user_metadata: { full_name: 42 as never },
    });
    expect(mod.deriveAccount(user)).toEqual({ signedIn: true, provider: 'google', name: null });
  });

  it('signs in with a null name when the user has no metadata', () => {
    const user = mkUser({ identities: [{ provider: 'apple' }] as never });
    expect(mod.deriveAccount(user)).toEqual({ signedIn: true, provider: 'apple', name: null });
  });

  it('is signed out when no known provider is attached', () => {
    const user = mkUser({
      identities: [{ provider: 'facebook' }] as never,
      app_metadata: {},
    });
    expect(mod.deriveAccount(user)).toEqual(mod.SIGNED_OUT);
  });
});

describe('getAccount', () => {
  it('is signed out (and reads nothing) when Supabase is disabled', async () => {
    const { mod, auth } = load(false);
    expect(await mod.getAccount()).toEqual(mod.SIGNED_OUT);
    expect(auth.currentUser).not.toHaveBeenCalled();
  });

  it('derives the account from the live user', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(
      mkUser({ identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    expect(await mod.getAccount()).toEqual({ signedIn: true, provider: 'apple', name: 'Nick' });
  });

  it('marks identity unknown and falls back to the local session when getUser fails', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockRejectedValue(new Error('network'));
    auth.sessionUser.mockResolvedValue(
      mkUser({ identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    expect(await mod.getAccount()).toEqual({
      signedIn: true,
      provider: 'apple',
      name: 'Nick',
      identityUnknown: true,
    });
  });

  it('marks identity unknown with signed-out display when both reads fail', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockRejectedValue(new Error('network'));
    auth.sessionUser.mockRejectedValue(new Error('storage'));
    expect(await mod.getAccount()).toEqual(mod.ACCOUNT_IDENTITY_UNKNOWN);
  });
});

describe('accountDeleteBlockedReason', () => {
  const { mod } = load(true);

  it('blocks delete when identity is unknown', () => {
    expect(mod.accountDeleteBlockedReason({ ...mod.SIGNED_OUT, identityUnknown: true })).toMatch(
      /verify your account status/i,
    );
  });

  it('allows delete when identity was verified', () => {
    expect(mod.accountDeleteBlockedReason({ signedIn: true, provider: 'apple', name: 'Nick', uid: 'u1' })).toBeNull();
  });

  it('blocks when there is no session, so the row never offers a dialog that can only refuse', () => {
    const { mod } = load(true);
    expect(mod.accountDeleteBlockedReason({ ...mod.SIGNED_OUT })).toMatch(/no journal on this device/i);
  });
});

describe('signIn', () => {
  it('rejects when Supabase is disabled', async () => {
    const { mod, auth } = load(false);
    await expect(mod.signIn('apple')).rejects.toThrow('Sign-in requires the Supabase backend');
    expect(auth.nativeSignIn).not.toHaveBeenCalled();
  });

  it('runs the native flow and maps the returned user', async () => {
    const { mod, auth } = load(true);
    auth.nativeSignIn.mockResolvedValue(mkUser({ identities: [{ provider: 'google' }] as never, user_metadata: {} }));
    expect(await mod.signIn('google')).toEqual({ signedIn: true, provider: 'google', name: null });
    expect(auth.nativeSignIn).toHaveBeenCalledWith('google', expect.any(Object));
  });

  it('marks the account when the native flow claims anonymous data', async () => {
    const { mod, auth } = load(true);
    auth.nativeSignIn.mockImplementation(async (_provider, { onAnonymousClaimed }) => {
      await onAnonymousClaimed('permanent-user');
      return mkUser({ id: 'permanent-user', identities: [{ provider: 'google' }] as never, user_metadata: {} });
    });
    expect(await mod.signIn('google')).toEqual({
      signedIn: true, provider: 'google', name: null, uid: 'permanent-user', anonymousDataClaimed: true,
    });
  });

  it('awaits the post-claim callback before returning the account', async () => {
    const { mod, auth } = load(true);
    const onAnonymousClaimed = jest.fn().mockResolvedValue(undefined);
    auth.nativeSignIn.mockImplementation(async (_provider, callbacks) => {
      await callbacks.onAnonymousClaimed('permanent-user');
      return mkUser({ id: 'permanent-user', identities: [{ provider: 'google' }] as never, user_metadata: {} });
    });
    await expect(mod.signIn('google', { onAnonymousClaimed })).resolves.toMatchObject({
      uid: 'permanent-user', anonymousDataClaimed: true,
    });
    expect(onAnonymousClaimed).toHaveBeenCalledWith('permanent-user');
  });

  it('is signed out when the native flow returns no user', async () => {
    const { mod, auth } = load(true);
    auth.nativeSignIn.mockResolvedValue(null);
    expect(await mod.signIn('apple')).toEqual(mod.SIGNED_OUT);
  });
});

describe('signOut', () => {
  it('signs out of Supabase and returns signed-out', async () => {
    const { mod, auth } = load(true);
    auth.nativeSignOut.mockResolvedValue(undefined);
    expect(await mod.signOut()).toEqual(mod.SIGNED_OUT);
    expect(auth.nativeSignOut).toHaveBeenCalled();
  });

  it('returns signed-out without a Supabase call when disabled', async () => {
    const { mod, auth } = load(false);
    expect(await mod.signOut()).toEqual(mod.SIGNED_OUT);
    expect(auth.nativeSignOut).not.toHaveBeenCalled();
  });
});

describe('deleteAccount', () => {
  it('deletes the account via Supabase and returns signed-out', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(
      mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    auth.deleteAccount.mockResolvedValue({
      audio: { kind: 'confirmed' },
      outstandingArtifacts: 0,
      residueKnown: true,
    });
    expect(await mod.deleteAccount({ signedIn: true, uid: 'u1' })).toEqual({
      account: mod.SIGNED_OUT,
      audio: { kind: 'confirmed' },
      outstandingArtifacts: 0,
      residueKnown: true,
    });
    expect(auth.deleteAccount).toHaveBeenCalledWith({ uid: 'u1', anonymous: false });
  });

  it('carries an unconfirmed purge outcome back to the caller', async () => {
    // The deletion still succeeded; what must not be lost is that the audio removal could
    // not confirm itself, so the screen can say that instead of a flat success (GOO-670).
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(
      mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    auth.deleteAccount.mockResolvedValue({
      audio: { kind: 'unconfirmed', reason: 'remove-failed' },
      outstandingArtifacts: 0,
      residueKnown: true,
    });
    expect(await mod.deleteAccount({ signedIn: true, uid: 'u1' })).toEqual({
      account: mod.SIGNED_OUT,
      audio: { kind: 'unconfirmed', reason: 'remove-failed' },
      outstandingArtifacts: 0,
      residueKnown: true,
    });
  });

  it('carries the server-side residue count back to the caller', async () => {
    // A spotless audio purge does not mean the deletion is complete: delete_account also
    // registers AssemblyAI transcripts, and the screen has to be able to say so (GOO-670).
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(
      mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    auth.deleteAccount.mockResolvedValue({
      audio: { kind: 'confirmed' },
      outstandingArtifacts: 2,
      residueKnown: true,
    });
    expect(await mod.deleteAccount({ signedIn: true, uid: 'u1' })).toEqual({
      account: mod.SIGNED_OUT,
      audio: { kind: 'confirmed' },
      outstandingArtifacts: 2,
      residueKnown: true,
    });
  });

  it('refuses delete when identity could not be verified', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockRejectedValue(new Error('network'));
    auth.sessionUser.mockResolvedValue(
      mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    await expect(mod.deleteAccount({ signedIn: true, uid: 'u1' })).rejects.toThrow(/verify your account status/i);
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses delete with an AccountDeleteBlockedError so callers can surface the reason', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockRejectedValue(new Error('network'));
    auth.sessionUser.mockResolvedValue(
      mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    const rejection = mod.deleteAccount({ signedIn: true, uid: 'u1' }).catch((error: unknown) => error);
    await expect(rejection).resolves.toBeInstanceOf(mod.AccountDeleteBlockedError);
    await expect(rejection).resolves.toMatchObject({ message: expect.stringMatching(/verify your account status/i) });
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses delete when the re-read account is not the one the user confirmed', async () => {
    // The dialog was worded for a signed-out journal, and the re-read found a permanent
    // account. Deleting now would erase it under "there is no account to delete" (GOO-525).
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(
      mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never, user_metadata: { full_name: 'Nick' } }),
    );
    const rejection = mod.deleteAccount({ signedIn: false, uid: 'u1' }).catch((error: unknown) => error);
    await expect(rejection).resolves.toBeInstanceOf(mod.AccountDeleteBlockedError);
    await expect(rejection).resolves.toMatchObject({ message: expect.stringMatching(/changed/i) });
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses delete when a confirmed account turns out to be signed out', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u1', is_anonymous: true }));
    await expect(mod.deleteAccount({ signedIn: true, uid: 'u1' })).rejects.toBeInstanceOf(mod.AccountDeleteBlockedError);
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('deletes an anonymous journal the user confirmed as one', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u1', is_anonymous: true }));
    auth.deleteAccount.mockResolvedValue({ audio: { kind: 'confirmed' }, outstandingArtifacts: 0, residueKnown: true });
    await expect(mod.deleteAccount({ signedIn: false, uid: 'u1', anonymous: true })).resolves.toMatchObject({
      account: mod.SIGNED_OUT,
    });
    expect(auth.deleteAccount).toHaveBeenCalledWith({ uid: 'u1', anonymous: true });
    expect(auth.deleteAccount).toHaveBeenCalled();
  });

  it('refuses when the session moved to another account while the dialog was open', async () => {
    // Account A was confirmed; the session now holds account B, signed in just the same.
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u2', identities: [{ provider: 'apple' }] as never }));
    await expect(mod.deleteAccount({ signedIn: true, uid: 'u1' })).rejects.toBeInstanceOf(mod.AccountDeleteBlockedError);
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses when an anonymous journal was confirmed but the session is now a linked account', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u1', app_metadata: {} }));
    await expect(mod.deleteAccount({ signedIn: false, uid: 'u1', anonymous: true })).rejects.toBeInstanceOf(
      mod.AccountDeleteBlockedError,
    );
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses when no account was confirmed at all', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never }));
    await expect(mod.deleteAccount({ signedIn: true })).rejects.toBeInstanceOf(mod.AccountDeleteBlockedError);
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('reports a session that switched after the re-check as a blocked delete', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never }));
    auth.deleteAccount.mockRejectedValue(new auth.AccountSessionChangedError());
    const rejection = mod.deleteAccount({ signedIn: true, uid: 'u1' }).catch((e: unknown) => e);
    await expect(rejection).resolves.toBeInstanceOf(mod.AccountDeleteBlockedError);
    await expect(rejection).resolves.toMatchObject({ message: expect.stringMatching(/changed/i) });
  });

  it('passes any other deletion failure through unchanged', async () => {
    const { mod, auth } = load(true);
    auth.currentUser.mockResolvedValue(mkUser({ id: 'u1', identities: [{ provider: 'apple' }] as never }));
    const failure = new Error('rpc failed');
    auth.deleteAccount.mockRejectedValue(failure);
    await expect(mod.deleteAccount({ signedIn: true, uid: 'u1' })).rejects.toBe(failure);
  });

  it('returns signed-out without a Supabase call when disabled, and claims nothing confirmed', async () => {
    // Firebase mode deletes nothing at all, so reporting a confirmed purge there would be
    // the same false success in a branch nobody looks at.
    const { mod, auth } = load(false);
    expect(await mod.deleteAccount({ signedIn: true, uid: 'u1' })).toEqual({
      account: mod.SIGNED_OUT,
      audio: { kind: 'unconfirmed', reason: 'list-failed' },
      outstandingArtifacts: 0,
      residueKnown: true,
    });
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });
});

describe('AuthCancelledError re-export', () => {
  it('is exposed for callers to branch on', () => {
    const { mod } = load(true);
    expect(typeof mod.AuthCancelledError).toBe('function');
  });
});
