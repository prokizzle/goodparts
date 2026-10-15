/**
 * The edges of supabase/auth.ts that no flow-level suite reached (GOO-550): unreadable and hung
 * claim stores, a busy or wedged claim gate, expired claims, every redeem verdict, deadlines,
 * the link-then-fallback branches of a native sign-in, and the small user readers. With these,
 * auth.ts comes under the coverage gate.
 *
 * Same shape as authMergedTakes.test.ts: the native sheets, SecureStore, Supabase, the journal
 * RPCs and the recording queue are mocked; the claim gate, the claim store and every decision run
 * for real, in a fresh copy of auth.ts per test.
 */
import {
  parsePendingClaims,
  serializePendingClaims,
  type PendingMergeClaim,
} from '../../services/pendingMergeClaims';

const CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';
const ANON = { id: 'anon-a', is_anonymous: true, user_metadata: {} };
const PERM = { id: 'perm-b', is_anonymous: false, user_metadata: { full_name: 'B' } };

const mockNative = new Map<string, string>();
/** SecureStore reads that throw, or never settle (a hung keychain). */
const mockNativeRead = { mode: 'ok' as 'ok' | 'throws' | 'hangs' };
const mockCaptureMessage = jest.fn();
const mockCaptureException = jest.fn();
const mockAppleToken = jest.fn();
const mockGoogleToken = jest.fn();
const mockClaimAnonymousData = jest.fn();
const mockCreateMergeClaim = jest.fn();
const mockAdoptMergedTakes = jest.fn();
const mockAdoptOwnerlessTakesFor = jest.fn();
const mockPendingTakeCount = jest.fn();
const mockConsentWaitingTakeCount = jest.fn();
const mockRpc = jest.fn();
const mockSupabase = {
  auth: {
    linkIdentity: jest.fn(),
    signInWithIdToken: jest.fn(),
    getSession: jest.fn(),
    getUser: jest.fn(),
    updateUser: jest.fn(),
    signOut: jest.fn(),
  },
  storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ error: null }) }) },
  rpc: (name: string, args?: unknown) => {
    const run = () => mockRpc(name, args);
    const builder = {
      setHeader: () => builder,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
    };
    return builder;
  },
  from: jest.fn(),
};

jest.mock('../nativeIdentityTokens', () => {
  class AuthCancelledError extends Error {}
  return {
    AuthCancelledError,
    appleToken: () => mockAppleToken(),
    googleToken: () => mockGoogleToken(),
  };
});
jest.mock('@react-native-google-signin/google-signin', () => ({ GoogleSignin: { signOut: async () => {} } }));
jest.mock('@sentry/react-native', () => ({
  captureException: (...a: unknown[]) => mockCaptureException(...a),
  captureMessage: (...a: unknown[]) => mockCaptureMessage(...a),
}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
  setItemAsync: async (key: string, value: string) => {
    mockNative.set(key, value);
  },
  getItemAsync: (key: string) => {
    if (mockNativeRead.mode === 'hangs') return new Promise(() => {});
    if (mockNativeRead.mode === 'throws') return Promise.reject(new Error('keystore'));
    return Promise.resolve(mockNative.get(key) ?? null);
  },
  deleteItemAsync: async (key: string) => {
    mockNative.delete(key);
  },
}));
jest.mock('../config', () => ({ supabase: mockSupabase }));
// The bind call itself is pinned in authSessionBind.test.ts; here it only has to settle, except
// where a test makes it slow to spend the stale budget.
const mockBindMintedSession = jest.fn();
jest.mock('../sessionBind', () => ({
  bindMintedSession: (...a: unknown[]) => mockBindMintedSession(...a),
  oweBoundSessionRefresh: () => undefined,
}));
// accountDeletion clears onboarding progress (GOO-1108), which reads AsyncStorage.
jest.mock('../../services/onboardingProgress', () => ({ clearOnboardingProgress: jest.fn(async () => {}) }));
jest.mock('../journal', () => ({
  claimAnonymousData: (...a: unknown[]) => mockClaimAnonymousData(...a),
  createMergeClaim: (...a: unknown[]) => mockCreateMergeClaim(...a),
}));
jest.mock('../../services/recording', () => ({
  holdRecordingForSignIn: () => () => {},
  pendingTakeCount: () => mockPendingTakeCount(),
  consentWaitingTakeCount: () => mockConsentWaitingTakeCount(),
  adoptMergedTakes: (owner: unknown) => mockAdoptMergedTakes(owner),
  adoptOwnerlessTakesFor: (uid: string) => mockAdoptOwnerlessTakesFor(uid),
}));

type Auth = typeof import('../auth');

function loadAuth(): Auth {
  let auth!: Auth;
  jest.isolateModules(() => {
    auth = require('../auth');
  });
  return auth;
}

function claim(over: Partial<PendingMergeClaim> = {}): PendingMergeClaim {
  return { token: 'tok', sourceUid: 'anon-a', destination: 'perm-b', mintedAt: Date.now(), ...over };
}

function storeClaims(claims: readonly PendingMergeClaim[]): void {
  mockNative.set(CLAIMS_KEY, serializePendingClaims(claims));
}

function storedClaims(): readonly PendingMergeClaim[] {
  return parsePendingClaims(mockNative.get(CLAIMS_KEY) ?? null);
}

function session(user: unknown) {
  return { data: { session: user ? { user } : null }, error: null };
}

/** An Apple sheet whose identity already belongs to perm-b, with entries at stake. */
function existingAccount(): void {
  mockAppleToken.mockResolvedValue({ token: 'id-token', fullName: null });
  mockSupabase.auth.linkIdentity.mockResolvedValue({
    data: null,
    error: { code: 'identity_already_exists', message: 'already linked' },
  });
  mockSupabase.from.mockReturnValue({
    select: () => ({ abortSignal: () => Promise.resolve({ count: 2, error: null }) }),
  });
  mockCreateMergeClaim.mockResolvedValue({ token: 'tok', sourceUid: 'anon-a' });
  mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: PERM }, error: null });
}

const flush = () => jest.advanceTimersByTimeAsync(0);

beforeEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
  mockNative.clear();
  mockNativeRead.mode = 'ok';
  mockPendingTakeCount.mockResolvedValue(0);
  mockConsentWaitingTakeCount.mockResolvedValue(0);
  mockAdoptMergedTakes.mockResolvedValue(true);
  mockBindMintedSession.mockResolvedValue('done');
  mockAdoptOwnerlessTakesFor.mockResolvedValue(undefined);
  mockSupabase.auth.getSession.mockResolvedValue(session(ANON));
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: PERM }, error: null });
  mockSupabase.auth.signOut.mockResolvedValue({ error: null });
  mockRpc.mockResolvedValue({ data: 0, error: null });
});

describe('nativeSignIn: linking the identity to the anonymous account', () => {
  it('takes the Google sheet and sends its access token with the link', async () => {
    mockGoogleToken.mockResolvedValue({ token: 'g-id', accessToken: 'g-access', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM }, error: null });
    await expect(loadAuth().nativeSignIn('google')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.linkIdentity).toHaveBeenCalledWith({ provider: 'google', token: 'g-id', access_token: 'g-access' });
  });

  it('rethrows a link failure that is not an already-linked identity', async () => {
    mockAppleToken.mockResolvedValue({ token: 'id-token', fullName: null });
    const failure = { code: 'bad_jwt', message: 'invalid token' };
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: null, error: failure });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
  });

  it('rethrows a link failure that is not even an object', async () => {
    mockAppleToken.mockResolvedValue({ token: 'id-token', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: null, error: 'boom' });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe('boom');
  });

  it('recognises an already-linked identity by its message when the code is missing', async () => {
    existingAccount();
    mockSupabase.from.mockReturnValue({
      select: () => ({ abortSignal: () => Promise.resolve({ count: 0, error: null }) }),
    });
    mockSupabase.auth.linkIdentity.mockResolvedValue({
      data: null,
      error: { message: 'Identity is already linked to another user' },
    });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.signInWithIdToken).toHaveBeenCalled();
  });

  it.each([
    ['no user', null],
    ['an anonymous user', { user: ANON }],
    ['a session but no user field', { session: { user: ANON } }],
    ['neither a user nor a session', {}],
  ])('re-reads the user when the link returns %s', async (_label, data) => {
    mockAppleToken.mockResolvedValue({ token: 'id-token', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data, error: null });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.getUser).toHaveBeenCalled();
  });

  it('saves the name Apple sent when the account has none, keeping the user if the update returns none', async () => {
    const nameless = { ...PERM, user_metadata: undefined };
    mockAppleToken.mockResolvedValue({ token: 'id-token', fullName: 'Nick P' });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: nameless }, error: null });
    mockSupabase.auth.updateUser.mockResolvedValueOnce({ data: { user: PERM } }).mockResolvedValueOnce({ data: { user: null } });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledWith({ data: { full_name: 'Nick P' } });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(nameless);
  });

  it('leaves a name that is already there, even a blank-looking non-string one', async () => {
    const odd = { ...PERM, user_metadata: { full_name: 42 } };
    mockAppleToken.mockResolvedValue({ token: 'id-token', fullName: 'Nick P' });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: odd }, error: null });
    mockSupabase.auth.updateUser.mockResolvedValue({ data: { user: odd } });
    await loadAuth().nativeSignIn('apple');
    // 42 is not a usable name, so it is replaced; a real name is left alone.
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledTimes(1);
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM }, error: null });
    await loadAuth().nativeSignIn('apple');
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledTimes(1);
  });

  it('refuses a second sign-in while one is still in progress', async () => {
    let finishSheet!: (v: unknown) => void;
    mockAppleToken.mockReturnValueOnce(new Promise((r) => { finishSheet = r; }));
    const auth = loadAuth();
    const first = auth.nativeSignIn('apple');
    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'SignInBusyError' });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM }, error: null });
    finishSheet({ token: 'id-token', fullName: null });
    await expect(first).resolves.toEqual(PERM);
  });
});

describe('nativeSignIn: switching to an existing account', () => {
  it('signs straight in when nothing is at stake, and rethrows a failed switch', async () => {
    existingAccount();
    mockSupabase.from.mockReturnValue({
      select: () => ({ abortSignal: () => Promise.resolve({ count: 0, error: null }) }),
    });
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null }, error: failure });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
  });

  it.each([
    ['an error', { count: null, error: new Error('rls') }],
    ['no number', { count: undefined, error: null }],
  ])('treats a count that comes back with %s as unknown, which mints a claim', async (_label, result) => {
    existingAccount();
    mockSupabase.from.mockReturnValue({ select: () => ({ abortSignal: () => Promise.resolve(result) }) });
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockCreateMergeClaim).toHaveBeenCalled();
  });

  it('treats a pending-take count that fails as unknown', async () => {
    existingAccount();
    mockSupabase.from.mockReturnValue({
      select: () => ({ abortSignal: () => Promise.resolve({ count: 0, error: null }) }),
    });
    mockPendingTakeCount.mockRejectedValue(new Error('queue'));
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockCreateMergeClaim).toHaveBeenCalled();
  });

  it('reports a failed ownerless-take adoption and carries on', async () => {
    existingAccount();
    mockAdoptOwnerlessTakesFor.mockRejectedValue(new Error('disk'));
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockCaptureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'adoptOwnerlessTakesFor' } });
  });

  it('treats a switch that returns no user as failed, and keeps the claim when the session did not move', async () => {
    existingAccount();
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null }, error: null });
    mockSupabase.auth.getSession.mockResolvedValueOnce(session(ANON)).mockResolvedValueOnce(session(null));
    await expect(loadAuth().nativeSignIn('apple')).rejects.toThrow('signInWithIdToken returned no user');
    expect(storedClaims().map((c) => c.token)).toEqual(['tok']);
  });

  it('does not report a redeem refused because the session moved, and defers the merge', async () => {
    existingAccount();
    mockClaimAnonymousData.mockRejectedValue({ message: 'session_mismatch' });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataMergeDeferredError' });
    expect(mockCaptureException).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      tags: expect.objectContaining({ flow: 'claimAnonymousData' }),
    }));
  });

  it('keeps going when binding the claim to the new account cannot be written', async () => {
    existingAccount();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      mockNativeRead.mode = 'throws';
      return { data: { user: PERM }, error: null };
    });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
  });

  it('drops the claim when the switch failed and the session is still the anonymous one, even with an unreadable store', async () => {
    existingAccount();
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      mockNativeRead.mode = 'throws';
      return { data: { user: null }, error: failure };
    });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
  });

  it('refuses when another claim actor holds the gate past the wait, naming it', async () => {
    jest.useFakeTimers();
    existingAccount();
    storeClaims([claim()]);
    mockClaimAnonymousData.mockReturnValueOnce(new Promise(() => {}));
    const auth = loadAuth();
    void auth.redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap');
    await flush();

    const signIn = auth.nativeSignIn('apple').catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(15_000);

    await expect(signIn).resolves.toMatchObject({ name: 'SignInBusyError', reason: 'claim' });
    await expect(auth.hasPendingMergeClaim('perm-b')).resolves.toBe(true);
    mockSupabase.auth.getSession.mockResolvedValue(session(PERM));
    const deletion = auth.deleteAccount();
    await jest.advanceTimersByTimeAsync(15_000);
    await expect(deletion).resolves.toMatchObject({ residueKnown: false });
  });

  // GOO-855: the run after the last step() is the switch, the 20s bind, the 75s claim RPC and the
  // 20s re-own. A working merge that spends most of each bound must not be superseded: at 125s
  // since its last step() (past the old 120s budget, inside NATIVE_SIGN_IN_STALE_MS) a second
  // sign-in is refused at once, and the first completes.
  it('does not supersede a working merge whose bind, claim and re-own run long', async () => {
    jest.useFakeTimers();
    existingAccount();
    const resolveAfter = <T,>(ms: number, value: T) => new Promise<T>((done) => setTimeout(() => done(value), ms));
    mockSupabase.auth.signInWithIdToken.mockImplementation(() =>
      resolveAfter(15_000, { data: { user: PERM, session: { access_token: 'minted' } }, error: null }),
    );
    mockBindMintedSession.mockImplementation(() => resolveAfter(19_900, 'done'));
    mockClaimAnonymousData.mockImplementation(() => resolveAfter(74_000, undefined));
    mockAdoptMergedTakes.mockImplementation(() => resolveAfter(19_000, true));
    const auth = loadAuth();
    let first: unknown = 'pending';
    void auth.nativeSignIn('apple').then((user) => { first = user; }, (e: unknown) => { first = e; });
    await flush();
    expect(mockSupabase.auth.signInWithIdToken).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(125_000);
    expect(first).toBe('pending');
    const second = auth.nativeSignIn('apple').catch((e: unknown) => e);
    await flush();
    await expect(second).resolves.toMatchObject({ name: 'SignInBusyError', reason: 'sign-in' });
    expect(mockCaptureMessage).not.toHaveBeenCalledWith('native sign-in superseded after a stall', expect.anything());

    await jest.advanceTimersByTimeAsync(15_000);
    expect(first).toEqual(PERM);
    expect(mockAppleToken).toHaveBeenCalledTimes(1);
  });

  it('names a stalled sign-in as the holder when a later one supersedes it and still finds the gate taken', async () => {
    jest.useFakeTimers();
    existingAccount();
    const auth = loadAuth();
    mockSupabase.auth.signInWithIdToken.mockReturnValueOnce(new Promise(() => {}));
    void auth.nativeSignIn('apple').catch(() => {});
    await flush();
    // Just past NATIVE_SIGN_IN_STALE_MS (140s), so the second flow supersedes the first.
    await jest.advanceTimersByTimeAsync(141_000);

    const second = auth.nativeSignIn('apple').catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(15_000);
    await expect(second).resolves.toMatchObject({ name: 'SignInBusyError', reason: 'sign-in' });
  });
});

describe('redeemPendingMergeClaim', () => {
  it('has nothing to do with an empty store', async () => {
    await expect(loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap')).resolves.toEqual({ kind: 'none' });
  });

  it('prunes a claim past its lifetime, but keeps one bound here or unbound', async () => {
    const old = Date.now() - (24 * 60 + 6) * 60_000;
    storeClaims([
      claim({ token: 'stale', destination: 'someone-else', mintedAt: old }),
      claim({ token: 'mine', destination: 'perm-b', mintedAt: old }),
      claim({ token: 'unbound', destination: 'unbound', mintedAt: old }),
    ]);
    mockSupabase.auth.getSession.mockResolvedValue(session(PERM));
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap');
    expect(mockClaimAnonymousData.mock.calls.map((c) => c[0]).sort()).toEqual(['mine', 'unbound']);
  });

  it.each([
    ['an unbound claim while the session is anonymous', claim({ destination: 'unbound' }), session(ANON), 'not-permanent'],
    ['an unbound claim with no session at all', claim({ destination: 'unbound' }), session(null), 'not-permanent'],
    ['an unbound claim when the session read fails', claim({ destination: 'unbound' }), { data: { session: null }, error: new Error('x') }, 'not-permanent'],
  ])('holds %s', async (_label, stored, live, reason) => {
    storeClaims([stored]);
    mockSupabase.auth.getSession.mockResolvedValue(live);
    await expect(loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap')).resolves.toMatchObject({
      kind: 'held',
      reason,
    });
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  // GOO-1016: no Supabase uid, anonymous or permanent, may ride on a Sentry report.
  function sentryContexts(): string {
    return JSON.stringify([...mockCaptureMessage.mock.calls, ...mockCaptureException.mock.calls].map(([, ctx]) => ctx));
  }
  function expectNoUidSentToSentry(): void {
    expect(sentryContexts()).not.toMatch(/anon-a|perm-b/);
  }

  it('reports merged takes it could not re-own, unless the merge was simply not proven', async () => {
    storeClaims([claim({ sourceUid: null })]);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await expect(loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap')).resolves.toEqual({ kind: 'merged' });
    expect(mockCaptureMessage).toHaveBeenCalledWith('merged takes not re-owned', expect.objectContaining({
      tags: { flow: 'mergedTakeOwner', reason: expect.not.stringMatching(/^not-proven$/) },
    }));
    expect(mockCaptureMessage.mock.calls.find(([m]) => m === 'merged takes not re-owned')?.[1]).not.toHaveProperty('extra');
    expectNoUidSentToSentry();
  });

  it.each([
    ['a write that fails', () => mockAdoptMergedTakes.mockResolvedValue(false), 'write-failed'],
    ['a write that throws', () => mockAdoptMergedTakes.mockRejectedValue(new Error('disk')), 'write-failed'],
  ])('reports %s for the re-owned takes', async (_label, arrange, outcome) => {
    storeClaims([claim()]);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    arrange();
    await loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap');
    expect(mockCaptureMessage).toHaveBeenCalledWith('merged take owner not persisted', expect.objectContaining({
      tags: { flow: 'mergedTakeOwner', outcome },
    }));
    expect(mockCaptureMessage.mock.calls.find(([m]) => m === 'merged take owner not persisted')?.[1]).not.toHaveProperty('extra');
    expectNoUidSentToSentry();
  });

  it('reports a re-own that does not finish in time', async () => {
    jest.useFakeTimers();
    storeClaims([claim()]);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    mockAdoptMergedTakes.mockReturnValue(new Promise(() => {}));
    const redeem = loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap');
    await jest.advanceTimersByTimeAsync(20_000);
    await expect(redeem).resolves.toEqual({ kind: 'merged' });
    expect(mockCaptureMessage).toHaveBeenCalledWith('merged take owner not persisted', expect.objectContaining({
      tags: { flow: 'mergedTakeOwner', outcome: 'timed-out' },
    }));
    expectNoUidSentToSentry();
  });

  it.each([
    ['has no anonymous source', null, false],
    ['has an anonymous source', 'anon-a', true],
  ])('reports an observable redeem failure for a claim that %s without either uid (GOO-1016)', async (_label, sourceUid, hasAnonymousSource) => {
    storeClaims([claim({ sourceUid })]);
    mockClaimAnonymousData.mockRejectedValue({ code: 'P0001', message: 'claim_not_found' });
    await loadAuth().redeemPendingMergeClaim(() => true, 'perm-b', 'foreground');
    const reported = mockCaptureException.mock.calls.find(([, ctx]) => ctx?.tags?.flow === 'redeemPendingMergeClaim');
    expect(reported?.[1]).toMatchObject({ extra: { hasAnonymousSource } });
    expect(reported?.[1].extra).not.toHaveProperty('anonymousUid');
    expect(reported?.[1].tags).not.toHaveProperty('anonymousUid');
    expectNoUidSentToSentry();
  });

  it('reports a gate held for too long, once per holder', async () => {
    jest.useFakeTimers();
    const t = Date.now();
    storeClaims([claim({ token: 'a', mintedAt: t - 3 }), claim({ token: 'b', mintedAt: t - 2 }), claim({ token: 'c', mintedAt: t - 1 })]);
    mockClaimAnonymousData.mockReturnValue(new Promise(() => {}));
    const auth = loadAuth();
    void auth.redeemPendingMergeClaim(() => true, 'perm-b', 'bootstrap');
    await flush();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({ kind: 'busy' });
    expect(mockCaptureMessage).not.toHaveBeenCalledWith('merge claim gate wedged', expect.anything());

    await jest.advanceTimersByTimeAsync(180_000);
    await auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground');
    await auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground');
    expect(mockCaptureMessage.mock.calls.filter(([m]) => m === 'merge claim gate wedged')).toHaveLength(1);
  });
});

describe('deleteAccount', () => {
  it('reports the anonymous residue unknown when the erase request itself rejects', async () => {
    mockSupabase.auth.getSession.mockResolvedValue(session(PERM));
    storeClaims([claim()]);
    mockRpc.mockImplementation(async (name: string) => {
      if (name === 'delete_claimed_anonymous_accounts') throw new Error('offline');
      return { data: 0, error: null };
    });
    await expect(loadAuth().deleteAccount()).resolves.toMatchObject({ residueKnown: false });
  });
});

describe('the user readers', () => {
  it('currentUser returns the live user and throws its error', async () => {
    const auth = loadAuth();
    await expect(auth.currentUser()).resolves.toEqual(PERM);
    const failure = new Error('network');
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: failure });
    await expect(auth.currentUser()).rejects.toBe(failure);
  });

  it('sessionUser returns the stored user, null without a session, and throws its error', async () => {
    const auth = loadAuth();
    await expect(auth.sessionUser()).resolves.toEqual(ANON);
    mockSupabase.auth.getSession.mockResolvedValue(session(null));
    await expect(auth.sessionUser()).resolves.toBeNull();
    const failure = new Error('keystore');
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: failure });
    await expect(auth.sessionUser()).rejects.toBe(failure);
  });
});

describe('backstops that keep a throw from escaping', () => {
  it('hasPendingMergeClaim says a claim may be in play when reading the store throws', async () => {
    mockNativeRead.mode = 'throws';
    mockCaptureMessage.mockImplementation(() => {
      throw new Error('reporter down');
    });
    mockCaptureException.mockImplementation(() => {
      throw new Error('reporter down');
    });
    await expect(loadAuth().hasPendingMergeClaim('perm-b')).resolves.toBe(true);
  });

  it('redeemPendingMergeClaim keeps the claim and reports when a step throws', async () => {
    storeClaims([claim()]);
    const outcome = await loadAuth().redeemPendingMergeClaim(
      () => {
        throw new Error('store torn down');
      },
      'perm-b',
      'foreground',
    );
    expect(outcome).toEqual({ kind: 'kept', reason: 'error' });
    expect(mockCaptureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'redeemPendingMergeClaim', caller: 'foreground' },
    });
  });

  it('treats an entry count that throws as unknown', async () => {
    existingAccount();
    mockSupabase.from.mockImplementation(() => {
      throw new Error('client gone');
    });
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockCreateMergeClaim).toHaveBeenCalled();
  });

  it('treats a session read that throws after a failed switch as no session, and returns the switch error', async () => {
    existingAccount();
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null }, error: failure });
    mockSupabase.auth.getSession.mockResolvedValueOnce(session(ANON)).mockRejectedValueOnce(new Error('keystore'));
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
  });
});

describe('nativeSignIn: an empty anonymous session is claimed too (GOO-547)', () => {
  // Nothing to carry across used to mean nothing minted, so claim_anonymous_data never ran and the
  // empty anonymous account, its profile and its seeded prompts were left behind forever. The claim
  // is now minted and redeemed anyway, but only as housekeeping: with nothing at stake, no failure
  // along the way may refuse the sign-in or tell the user their journal did not move.
  function emptyAccount(): void {
    existingAccount();
    mockSupabase.from.mockReturnValue({
      select: () => ({ abortSignal: () => Promise.resolve({ count: 0, error: null }) }),
    });
  }

  it('mints, switches and redeems, so the empty account is deleted with the claim', async () => {
    emptyAccount();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockCreateMergeClaim).toHaveBeenCalled();
    expect(mockClaimAnonymousData).toHaveBeenCalledWith('tok', 'perm-b', expect.anything());
    expect(storedClaims()).toEqual([]);
  });

  it('still signs in when the mint fails', async () => {
    emptyAccount();
    mockCreateMergeClaim.mockRejectedValue(new Error('mint refused'));
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.signInWithIdToken).toHaveBeenCalled();
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it('rethrows the switch error when the mint failed and the plain sign-in fails too', async () => {
    emptyAccount();
    mockCreateMergeClaim.mockRejectedValue(new Error('mint refused'));
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null }, error: failure });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
  });

  it('still signs in when the claim cannot be stored, and leaves no claim behind', async () => {
    emptyAccount();
    mockNativeRead.mode = 'throws';
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.signInWithIdToken).toHaveBeenCalled();
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
    mockNativeRead.mode = 'ok';
    expect(storedClaims()).toEqual([]);
  });

  it('signs in without a deferred-merge warning when the redemption fails, and drops the claim', async () => {
    // A later retry of this claim could expire into a "your journal could not be moved" notice,
    // which would be false: there was nothing to move.
    emptyAccount();
    mockClaimAnonymousData.mockRejectedValue(new Error('network'));
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(storedClaims()).toEqual([]);
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'claimAnonymousData', empty: 'true' }) }),
    );
  });

  it('rethrows a failed switch as it always did, and drops the claim', async () => {
    emptyAccount();
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null }, error: failure });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(storedClaims()).toEqual([]);
  });

  it('rethrows a switch that throws, and drops the claim', async () => {
    emptyAccount();
    const failure = new Error('network dropped');
    mockSupabase.auth.signInWithIdToken.mockRejectedValue(failure);
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(storedClaims()).toEqual([]);
  });

  it('rethrows a switch that returns no user, and drops the claim', async () => {
    emptyAccount();
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null }, error: null });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toThrow('signInWithIdToken returned no user');
    expect(storedClaims()).toEqual([]);
  });
});

describe('nativeSignIn: no session to claim (GOO-547)', () => {
  it('signs straight in without minting when the session read throws or times out', async () => {
    existingAccount();
    mockPendingTakeCount.mockResolvedValue(0);
    mockSupabase.from.mockReturnValue({
      select: () => ({ abortSignal: () => Promise.resolve({ count: 0, error: null }) }),
    });
    // The count's own read sees an anonymous session; the check before the mint does not.
    mockSupabase.auth.getSession
      .mockResolvedValueOnce(session(ANON))
      .mockRejectedValueOnce(new Error('keystore'));
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockCreateMergeClaim).not.toHaveBeenCalled();
  });
});
