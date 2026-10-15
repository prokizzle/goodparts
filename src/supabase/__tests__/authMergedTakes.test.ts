/**
 * How supabase/auth.ts turns a merge-claim outcome into re-owned takes (GOO-526).
 *
 * The proof rules are pure and pinned in mergedTakeOwners.test.ts. auth.ts is outside the coverage
 * gate, so these tests pin its wiring: ownerless takes stamped with the anonymous account before the switch, the destination recorded for
 * every request sent, and which outcomes hand a proven pair to recording.ts, before the claim is
 * cleared. The recording queue, storage, Supabase and the native sheets are mocked; the claim gate,
 * the token ledger and every decision run for real.
 */
import {
  parsePendingClaims,
  serializePendingClaims,
  type PendingMergeClaim,
} from '../../services/pendingMergeClaims';

const CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';
const PAIR = { from: 'anon-a', to: 'perm-b' };
const PERM_B = { id: 'perm-b', is_anonymous: false, user_metadata: { full_name: 'B' } };

/** Native SecureStore's own store, holding the list key (goes through claimSecureStore). */
const mockNative = new Map<string, string>();
/** Native SecureStore writes the fake drops, as a keychain that accepts a set and keeps nothing. */
const mockNativeDropsWrites = { value: false };
/** Native SecureStore calls that throw. */
const mockNativeThrows = { value: false };
/** Native SecureStore's `setItemAsync` alone throws; reads still succeed. */
const mockNativeWriteThrows = { value: false };
/** Every storage call and queue hand-off, in order. */
const mockOrder: string[] = [];
/** Keys whose writes the storage adapter swallows, as it does a failed SecureStore write. */
const mockClaimAnonymousData = jest.fn();
const mockCreateMergeClaim = jest.fn();
const mockAdoptMergedTakes = jest.fn();
const mockAdoptOwnerlessTakesFor = jest.fn();
const mockPendingTakeCount = jest.fn();
const mockRecordingHold = jest.fn();
const mockRecordingRelease = jest.fn();
const mockCaptureMessage = jest.fn();
const mockCaptureException = jest.fn();
const mockAppleSignIn = jest.fn();
const mockSupabase = {
  auth: {
    linkIdentity: jest.fn(),
    signInWithIdToken: jest.fn(),
    getSession: jest.fn(),
    getUser: jest.fn(),
    updateUser: jest.fn(),
  },
  from: jest.fn(),
};

jest.mock('expo-apple-authentication', () => ({
  signInAsync: (...args: unknown[]) => mockAppleSignIn(...args),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {},
  isSuccessResponse: () => false,
  statusCodes: {},
}));
jest.mock('@sentry/react-native', () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
  setItemAsync: async (key: string, value: string) => {
    if (mockNativeThrows.value || mockNativeWriteThrows.value) throw new Error('keystore');
    mockOrder.push(`native set ${key}`);
    if (!mockNativeDropsWrites.value) mockNative.set(key, value);
  },
  getItemAsync: async (key: string) => {
    if (mockNativeThrows.value) throw new Error('keystore');
    return mockNative.get(key) ?? null;
  },
  deleteItemAsync: async (key: string) => {
    mockNative.delete(key);
  },
}));
jest.mock('../config', () => ({ supabase: mockSupabase }));
// The bind call itself is pinned in authSessionBind.test.ts; here it only has to settle.
jest.mock('../sessionBind', () => ({ bindMintedSession: async () => 'done', oweBoundSessionRefresh: () => undefined }));
// accountDeletion clears onboarding progress (GOO-1108), which reads AsyncStorage.
jest.mock('../../services/onboardingProgress', () => ({ clearOnboardingProgress: jest.fn(async () => {}) }));
jest.mock('../journal', () => ({
  claimAnonymousData: (...args: unknown[]) => mockClaimAnonymousData(...args),
  createMergeClaim: (...args: unknown[]) => mockCreateMergeClaim(...args),
}));
jest.mock('../../services/recording', () => ({
  holdRecordingForSignIn: () => mockRecordingHold(),
  pendingTakeCount: () => mockPendingTakeCount(),
  adoptMergedTakes: (owner: unknown) => mockAdoptMergedTakes(owner),
  adoptOwnerlessTakesFor: (uid: string) => mockAdoptOwnerlessTakesFor(uid),
}));

type Auth = typeof import('../auth');

/** A fresh auth.ts: its claim gate and token ledger are per process. */
function loadAuth(): Auth {
  let auth!: Auth;
  jest.isolateModules(() => {
    auth = require('../auth');
  });
  return auth;
}

function supersedeActiveSignIn(auth: Auth): void {
  const now = Date.now.bind(Date);
  const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => now() + 10_000_000);
  mockAppleSignIn.mockImplementation(() => new Promise(() => {}));
  void auth.nativeSignIn('apple').catch(() => {});
  dateSpy.mockRestore();
}

function storedClaims(): readonly PendingMergeClaim[] {
  return parsePendingClaims(mockNative.get(CLAIMS_KEY) ?? null);
}

function storeClaims(claims: readonly PendingMergeClaim[]): void {
  mockNative.set(CLAIMS_KEY, serializePendingClaims(claims));
}

function listClaim(token: string, over: Partial<PendingMergeClaim> = {}): PendingMergeClaim {
  return { token, sourceUid: 'anon-a', destination: 'perm-b', mintedAt: Date.now(), ...over };
}

function storeClaim(): void {
  storeClaims([listClaim('tok')]);
}

/** The Apple sheet, an identity that already belongs to perm-b, and an anonymous journal to carry. */
function existingAccountSignIn(): void {
  mockAppleSignIn.mockResolvedValue({ identityToken: 'id-token', fullName: null });
  mockSupabase.auth.linkIdentity.mockResolvedValue({
    data: null,
    error: { code: 'identity_already_exists', message: 'Identity is already linked to another user' },
  });
  mockSupabase.from.mockReturnValue({
    select: () => ({ abortSignal: () => Promise.resolve({ count: 2, error: null }) }),
  });
  mockCreateMergeClaim.mockResolvedValue({ token: 'tok', sourceUid: 'anon-a' });
  mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
    mockOrder.push('switch');
    return { data: { user: PERM_B }, error: null };
  });
}

function mergedTakeWarnings(): unknown[][] {
  return mockCaptureMessage.mock.calls.filter(
    ([, context]) => (context as { tags?: { flow?: string } } | undefined)?.tags?.flow === 'mergedTakeOwner',
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  mockRecordingHold.mockReturnValue(mockRecordingRelease);
  mockNative.clear();
  mockNativeDropsWrites.value = false;
  mockNativeThrows.value = false;
  mockNativeWriteThrows.value = false;
  mockOrder.length = 0;
  mockAdoptMergedTakes.mockImplementation(async () => {
    mockOrder.push('adopt merged');
    return true;
  });
  mockAdoptOwnerlessTakesFor.mockImplementation(async () => {
    mockOrder.push('adopt ownerless');
  });
  mockPendingTakeCount.mockResolvedValue(1);
  mockSupabase.auth.getSession.mockResolvedValue({ data: { session: { user: PERM_B } }, error: null });
});

describe('a stored merge claim redeemed by a later attempt', () => {
  it('re-owns the takes of the account the claim was minted from, before it clears the claim', async () => {
    storeClaim();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'merged',
    });

    expect(mockAdoptMergedTakes.mock.calls).toEqual([[PAIR]]);
    expect(mockOrder.indexOf('adopt merged')).toBeLessThan(
      mockOrder.lastIndexOf(`native set ${CLAIMS_KEY}`),
    );
    expect(storedClaims()).toEqual([]);
    expect(mergedTakeWarnings()).toEqual([]);
  });

  it('reports a re-own whose merge list did not persist, and still clears the claim', async () => {
    storeClaim();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    mockAdoptMergedTakes.mockResolvedValue(false);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'merged',
    });

    expect(mockAdoptMergedTakes.mock.calls).toEqual([[PAIR]]);
    expect(mergedTakeWarnings()).toEqual([
      [
        'merged take owner not persisted',
        expect.objectContaining({ tags: { flow: 'mergedTakeOwner', outcome: 'write-failed' } }),
      ],
    ]);
    expect(storedClaims()).toEqual([]);
  });

  it.each([
    ['not_anonymous', { kind: 'spent', reason: 'not_anonymous' }],
    ['cannot_claim_self', { kind: 'spent', reason: 'cannot_claim_self' }],
    // Minted by an earlier launch, so nothing proves it was consumed rather than expired.
    ['claim_not_found', { kind: 'spent', reason: 'claim_not_found' }],
    ['something else went wrong', { kind: 'kept', reason: 'error' }],
  ])('re-owns nothing, silently, after %s', async (message, outcome) => {
    storeClaim();
    mockClaimAnonymousData.mockRejectedValue(new Error(message));
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual(outcome);

    expect(mockAdoptMergedTakes).not.toHaveBeenCalled();
    expect(mergedTakeWarnings()).toEqual([]);
  });

  it('re-owns nothing for a claim held for another account', async () => {
    storeClaim();
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'other-c', 'foreground')).resolves.toEqual({
      kind: 'held',
      reason: 'destination',
    });

    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
    expect(mockAdoptMergedTakes).not.toHaveBeenCalled();
    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok', sourceUid: 'anon-a', destination: 'perm-b' }),
    ]);
  });
});

describe('several stored claims (GOO-579)', () => {
  it('redeems the claim bound to this account and keeps the one bound to another', async () => {
    storeClaims([listClaim('tok-b'), listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'merged',
      outcomes: [{ kind: 'merged' }, { kind: 'held', reason: 'destination' }],
    });

    expect(mockClaimAnonymousData.mock.calls.map(([token]) => token)).toEqual(['tok-b']);
    expect(storedClaims().map((c) => c.token)).toEqual(['tok-c']);
  });

  it('attempts every claim for this account, and keeps the one whose attempt failed', async () => {
    const older = listClaim('tok-1', { mintedAt: Date.now() - 1000 });
    storeClaims([listClaim('tok-2'), older]);
    mockClaimAnonymousData
      .mockRejectedValueOnce(new Error('something else went wrong'))
      .mockResolvedValueOnce(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'kept',
      reason: 'error',
      outcomes: [{ kind: 'kept', reason: 'error' }, { kind: 'merged' }],
    });

    expect(mockClaimAnonymousData.mock.calls.map(([token]) => token)).toEqual(['tok-1', 'tok-2']);
    expect(storedClaims().map((c) => c.token)).toEqual(['tok-1']);
  });

  it('binds an unbound claim before redeeming it, and holds it when the bind is not durable', async () => {
    storeClaims([listClaim('tok', { destination: 'unbound' })]);
    mockNativeDropsWrites.value = true;
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'held',
      reason: 'destination-unknown',
    });
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it('holds, attempting nothing, when the store cannot be read', async () => {
    storeClaims([listClaim('tok')]);
    mockNativeThrows.value = true;
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'held',
      reason: 'destination-unknown',
    });
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it('answers hasPendingMergeClaim from the list', async () => {
    const auth = loadAuth();
    await expect(auth.hasPendingMergeClaim('perm-b')).resolves.toBe(false);
    storeClaims([listClaim('tok')]);
    await expect(auth.hasPendingMergeClaim('perm-b')).resolves.toBe(true);
    storeClaims([listClaim('tok', { destination: 'other-c' })]);
    await expect(auth.hasPendingMergeClaim('perm-b')).resolves.toBe(false);
  });

  it('leaves an unbound claim bound to the proven account after a failed attempt', async () => {
    storeClaims([listClaim('tok', { destination: 'unbound' })]);
    mockClaimAnonymousData.mockRejectedValue(new Error('something else went wrong'));
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'kept',
      reason: 'error',
    });

    expect(storedClaims()).toEqual([expect.objectContaining({ token: 'tok', destination: 'perm-b' })]);
  });

  it('stops once the live session moves on, without sending a later claim', async () => {
    let current = true;
    const isStillCurrent = (): boolean => {
      const value = current;
      current = false;
      return value;
    };
    storeClaims([
      listClaim('tok-1', { mintedAt: Date.now() - 1000 }),
      listClaim('tok-2', { mintedAt: Date.now() }),
    ]);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(isStillCurrent, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'merged',
      outcomes: [{ kind: 'merged' }, { kind: 'held', reason: 'session-moved' }],
    });

    expect(mockClaimAnonymousData.mock.calls.map(([token]) => token)).toEqual(['tok-1']);
  });

  it('answers hasPendingMergeClaim true when the native store throws', async () => {
    mockNativeThrows.value = true;
    const auth = loadAuth();

    await expect(auth.hasPendingMergeClaim('perm-b')).resolves.toBe(true);
  });

  it('reports a storage failure to Sentry', async () => {
    mockNativeThrows.value = true;
    const auth = loadAuth();

    await auth.hasPendingMergeClaim('perm-b');

    expect(mockCaptureMessage).toHaveBeenCalledWith(
      'merge claim storage failed',
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'mergeClaimStorage' }) }),
    );
  });
});

describe('a sign-in into an existing account that carries the anonymous journal', () => {
  it('mints into the claim list, stamps ownerless takes before the switch, and re-owns takes after the redeem', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();
    const onAnonymousClaimed = jest.fn();

    await expect(auth.nativeSignIn('apple', { onAnonymousClaimed })).resolves.toEqual(PERM_B);
    expect(onAnonymousClaimed).toHaveBeenCalledTimes(1);

    expect(mockAdoptOwnerlessTakesFor.mock.calls).toEqual([['anon-a']]);
    expect(mockAdoptMergedTakes.mock.calls).toEqual([[PAIR]]);
    const at = (step: string) => mockOrder.indexOf(step);
    expect(at(`native set ${CLAIMS_KEY}`)).toBeLessThan(at('adopt ownerless'));
    expect(at('adopt ownerless')).toBeLessThan(at('switch'));
    expect(at('switch')).toBeLessThan(at('adopt merged'));
    expect(at('adopt merged')).toBeLessThan(mockOrder.lastIndexOf(`native set ${CLAIMS_KEY}`));
    expect(storedClaims()).toEqual([]);
  });

  it('waits for post-claim work before completing native sign-in', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();
    const callbackError = new Error('post-claim work failed');
    const onAnonymousClaimed = jest.fn().mockRejectedValue(callbackError);

    await expect(auth.nativeSignIn('apple', { onAnonymousClaimed })).resolves.toEqual(PERM_B);
    expect(onAnonymousClaimed).toHaveBeenCalledWith('perm-b');
    expect(mockCaptureException).toHaveBeenCalledWith(
      callbackError,
      { tags: { flow: 'postClaimPurchaseSync' } },
    );
  });

  it('returns the claimed user if a newer sign-in supersedes it after the claim callback', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();
    const onAnonymousClaimed = jest.fn(() => supersedeActiveSignIn(auth));

    await expect(auth.nativeSignIn('apple', { onAnonymousClaimed })).resolves.toEqual(PERM_B);
    expect(onAnonymousClaimed).toHaveBeenCalledWith('perm-b');
  });

  it('still rejects a superseded link when no anonymous claim completed', async () => {
    mockAppleSignIn.mockResolvedValue({ identityToken: 'id-token', fullName: null });
    const auth = loadAuth();
    mockSupabase.auth.linkIdentity.mockImplementationOnce(async () => {
      return {
        data: {
          get user() {
            supersedeActiveSignIn(auth);
            return PERM_B;
          },
        },
        error: null,
      };
    });

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'SignInSupersededError' });
  });

  it('returns the claimed user if superseded after the authoritative user read', async () => {
    existingAccountSignIn();
    mockAppleSignIn.mockResolvedValue({ identityToken: 'id-token', fullName: { givenName: 'Nick', familyName: 'P' } });
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({
      data: { user: { id: 'perm-b', is_anonymous: true, user_metadata: {} } },
      error: null,
    });
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();
    const onAnonymousClaimed = jest.fn();
    mockSupabase.auth.getUser.mockImplementationOnce(async () => {
      supersedeActiveSignIn(auth);
      return { data: { user: { id: 'perm-b', is_anonymous: false, user_metadata: {} } }, error: null };
    });

    await expect(auth.nativeSignIn('apple', { onAnonymousClaimed })).resolves.toMatchObject({ id: 'perm-b' });
    expect(onAnonymousClaimed).toHaveBeenCalledWith('perm-b');
  });

  it('still rejects a superseded profile update when no anonymous claim completed', async () => {
    mockAppleSignIn.mockResolvedValue({ identityToken: 'id-token', fullName: { givenName: 'Nick', familyName: 'P' } });
    mockSupabase.auth.linkIdentity.mockResolvedValue({
      data: { user: { id: 'perm-b', is_anonymous: true, user_metadata: {} } },
      error: null,
    });
    const auth = loadAuth();
    mockSupabase.auth.getUser.mockImplementationOnce(async () => {
      supersedeActiveSignIn(auth);
      return { data: { user: { id: 'perm-b', is_anonymous: false, user_metadata: {} } }, error: null };
    });

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'SignInSupersededError' });
  });

  it('re-owns the takes when a later attempt in this process finds the deferred claim consumed', async () => {
    existingAccountSignIn();
    // The sign-in's redeem loses its response after the server committed.
    mockClaimAnonymousData
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockRejectedValueOnce(new Error('claim_not_found'));
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataMergeDeferredError' });
    expect(mockAdoptMergedTakes).not.toHaveBeenCalled();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'spent',
      reason: 'claim_not_found',
      consumed: true,
    });
    expect(mockAdoptMergedTakes.mock.calls).toEqual([[PAIR]]);
    expect(storedClaims()).toEqual([]);
  });
});

describe('minting into the claim list (GOO-579, GOO-582)', () => {
  it('keeps a claim deferred for another account when a new one is minted', async () => {
    // Deferred earlier: minted from anon-old, held for perm-c.
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-old', destination: 'perm-c' })]);
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);

    // The new claim for perm-b redeemed and left; the old one is untouched for perm-c.
    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', sourceUid: 'anon-old', destination: 'perm-c' }),
    ]);

    // perm-c's own later attempt redeems it.
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'perm-c', is_anonymous: false } } },
      error: null,
    });
    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-c', 'foreground')).resolves.toEqual({
      kind: 'merged',
    });
    expect(storedClaims()).toEqual([]);
  });

  it('records the destination durably after the switch, before the redeem', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockImplementation(async () => {
      expect(storedClaims()).toEqual([expect.objectContaining({ token: 'tok', destination: 'perm-b' })]);
    });
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);
    expect(mockClaimAnonymousData).toHaveBeenCalledTimes(1);
  });

  it('refuses the sign-in when the claim write is dropped, before any switch', async () => {
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    const before = mockNative.get(CLAIMS_KEY);
    existingAccountSignIn();
    mockNativeDropsWrites.value = true;
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataWouldBeLostError' });
    expect(mockOrder).not.toContain('switch');
    expect(mockNative.get(CLAIMS_KEY)).toBe(before);
  });

  it('refuses the sign-in when the claim store cannot be read, before any switch', async () => {
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    const before = mockNative.get(CLAIMS_KEY);
    existingAccountSignIn();
    mockNativeThrows.value = true;
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataWouldBeLostError' });
    expect(mockOrder).not.toContain('switch');
    expect(mockNative.get(CLAIMS_KEY)).toBe(before);
  });

  it('refuses the sign-in when the claim write throws (the load having already succeeded), keeping a claim held for another account', async () => {
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    existingAccountSignIn();
    mockNativeWriteThrows.value = true;
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataWouldBeLostError' });
    expect(mockOrder).not.toContain('switch');
    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', destination: 'perm-c' }),
    ]);
  });

  it('refuses the sign-in when four live claims are already held', async () => {
    // A source distinct from this sign-in's own anon-a, so the cap check itself is what refuses
    // the mint, not the same-source drop rule (GOO-579) clearing the way for it.
    storeClaims(
      ['t1', 't2', 't3', 't4'].map((t) => listClaim(t, { sourceUid: `anon-${t}`, destination: `perm-${t}` })),
    );
    existingAccountSignIn();
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataWouldBeLostError' });
    expect(mockOrder).not.toContain('switch');
    expect(storedClaims()).toHaveLength(4);
  });

  it('drops every other claim from the same proven source, keeping claims from other sources (GOO-579)', async () => {
    storeClaims([
      listClaim('tok-old', { sourceUid: 'anon-a', destination: 'unbound' }),
      listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' }),
    ]);
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);

    const tokens = storedClaims().map((c) => c.token);
    expect(tokens).not.toContain('tok-old');
    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', sourceUid: 'anon-c', destination: 'perm-c' }),
    ]);
  });

});

describe('removing or binding only this sign-in\'s own claim, keeping others (GOO-579, GOO-582)', () => {
  it('removes only this flow\'s claim when a newer sign-in supersedes it right after ownerless takes are stamped', async () => {
    // Held for another account since before this sign-in started.
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    existingAccountSignIn();
    // Flow 1 (this test's own call) mints normally; the superseding flow 2 is made to fail at
    // its own mint, cleanly, so it never touches storage after taking over `activeSignIn`.
    mockCreateMergeClaim
      .mockResolvedValueOnce({ token: 'tok', sourceUid: 'anon-a' })
      .mockRejectedValueOnce(new Error('flow 2 must not mint'));
    const realDateNow = Date.now.bind(Date);
    const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => realDateNow());
    const auth = loadAuth();
    // Right after flow 1 stamps ownerless takes (the step before the `step()` this test targets),
    // start a second sign-in. Its own admission check reads a forced-future `Date.now()`, so it
    // reads flow 1's last progress mark as stale and supersedes it — the same mechanism a real
    // stalled sign-in would hit, compressed into one synchronous tick instead of two minutes. Flow
    // 1's next `step()` call (right after this resolves) then finds `activeSignIn` is no longer its
    // own record and throws SignInSupersededError, which is what this test is pinning.
    mockAdoptOwnerlessTakesFor.mockImplementation(async () => {
      mockOrder.push('adopt ownerless');
      dateSpy.mockImplementation(() => realDateNow() + 10_000_000);
      void auth.nativeSignIn('apple').catch(() => {});
      dateSpy.mockImplementation(() => realDateNow());
    });

    try {
      await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'SignInSupersededError' });
    } finally {
      dateSpy.mockRestore();
    }

    expect(mockOrder).not.toContain('switch');
    expect(mockAdoptOwnerlessTakesFor).toHaveBeenCalledTimes(1);
    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', destination: 'perm-c' }),
    ]);
  });

  it('removes only this sign-in\'s claim from failedSwitchError when the live session is still the minting account', async () => {
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    existingAccountSignIn();
    // The switch never landed: the live session is still the anonymous account the claim was
    // minted from.
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'anon-a', is_anonymous: true } } },
      error: null,
    });
    mockSupabase.auth.signInWithIdToken.mockRejectedValue(new Error('network dropped'));
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toThrow('network dropped');

    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', destination: 'perm-c' }),
    ]);
  });

  it('binds only this sign-in\'s claim from failedSwitchError when the live session is a permanent account', async () => {
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    existingAccountSignIn();
    // The switch reported failure, but the live session shows it happened anyway, onto a
    // permanent account that is not the one this sign-in tried to reach.
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'perm-other', is_anonymous: false } } },
      error: null,
    });
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({
      data: { user: null },
      error: new Error('switch refused'),
    });
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataMergeDeferredError' });

    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', destination: 'perm-c' }),
      expect.objectContaining({ token: 'tok', destination: 'perm-other' }),
    ]);
  });
});

describe('recording exclusion around native sign-in', () => {
  it.each(['apple', 'google'] as const)('refuses %s before opening a native sheet or counting data', async provider => {
    mockRecordingHold.mockReturnValue(null);
    const auth = loadAuth();
    await expect(auth.nativeSignIn(provider)).rejects.toMatchObject({ name: 'SignInBusyError', reason: 'recording' });
    expect(mockAppleSignIn).not.toHaveBeenCalled();
    expect(mockSupabase.auth.linkIdentity).not.toHaveBeenCalled();
    expect(mockPendingTakeCount).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signInWithIdToken).not.toHaveBeenCalled();
    expect(mockRecordingRelease).not.toHaveBeenCalled();
  });

  it.each(['success', 'cancel', 'failure'])('releases recording admission after %s', async outcome => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    mockAppleSignIn.mockImplementation(async () => {
      expect(mockRecordingHold).toHaveBeenCalledTimes(1);
      expect(mockRecordingRelease).not.toHaveBeenCalled();
      if (outcome !== 'success') throw { code: outcome === 'cancel' ? 'ERR_REQUEST_CANCELED' : 'broken' };
      return { identityToken: 'id-token', fullName: null };
    });
    const auth = loadAuth();
    if (outcome === 'success') await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);
    else await expect(auth.nativeSignIn('apple')).rejects.toBeDefined();
    expect(mockRecordingRelease).toHaveBeenCalledTimes(1);
  });
});

describe('the stranded-entry count before an existing-account sign-in (GOO-660)', () => {
  it('reads no table without a session, and counts nothing to lose', async () => {
    existingAccountSignIn();
    mockPendingTakeCount.mockResolvedValue(0);
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);

    expect(mockSupabase.from).not.toHaveBeenCalled();
    expect(mockCreateMergeClaim).not.toHaveBeenCalled();
  });

  it('treats an unreadable session as unknown, which blocks, and reads no table either', async () => {
    existingAccountSignIn();
    mockPendingTakeCount.mockResolvedValue(0);
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: new Error('keystore') });
    mockCreateMergeClaim.mockRejectedValue(new Error('no session'));
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toBeTruthy();

    expect(mockSupabase.from).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signInWithIdToken).not.toHaveBeenCalled();
  });
});
