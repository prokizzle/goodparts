/**
 * How supabase/auth.ts turns a merge-claim outcome into re-owned takes (GOO-526).
 *
 * The proof rules are pure and pinned in mergedTakeOwners.test.ts. auth.ts is outside the coverage
 * gate, so these tests pin its wiring: the token-paired origin record written and read back at mint,
 * ownerless takes stamped with the anonymous account before the switch, the destination recorded for
 * every request sent, and which outcomes hand a proven pair to recording.ts, before the claim is
 * cleared. The recording queue, storage, Supabase and the native sheets are mocked; the claim gate,
 * the token ledger and every decision run for real.
 */
import { encodeClaimOrigin } from '../../services/mergedTakeOwners';

const CLAIM_KEY = 'goodparts.pendingMergeClaim';
const DESTINATION_KEY = 'goodparts.pendingMergeClaimDestination';
const SOURCE_KEY = 'goodparts.pendingMergeClaimSource';
const ORIGIN_KEY = 'goodparts.pendingMergeClaimOrigin.v1';
const PAIR = { from: 'anon-a', to: 'perm-b' };
const PERM_B = { id: 'perm-b', is_anonymous: false, user_metadata: { full_name: 'B' } };

const mockSecure = new Map<string, string>();
/** Every storage call and queue hand-off, in order. */
const mockOrder: string[] = [];
/** Keys whose writes the storage adapter swallows, as it does a failed SecureStore write. */
const mockDroppedWrites = new Set<string>();
const mockClaimAnonymousData = jest.fn();
const mockCreateMergeClaim = jest.fn();
const mockAdoptMergedTakes = jest.fn();
const mockAdoptOwnerlessTakesFor = jest.fn();
const mockPendingTakeCount = jest.fn();
const mockCaptureMessage = jest.fn();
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
  captureException: () => {},
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
}));
jest.mock('../secureStorage', () => ({
  secureSessionStorage: {
    getItem: async (key: string) => mockSecure.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockOrder.push(`set ${key}`);
      if (!mockDroppedWrites.has(key)) mockSecure.set(key, value);
    },
    removeItem: async (key: string) => {
      mockOrder.push(`remove ${key}`);
      mockSecure.delete(key);
    },
  },
}));
jest.mock('../config', () => ({ supabase: mockSupabase }));
jest.mock('../journal', () => ({
  claimAnonymousData: (...args: unknown[]) => mockClaimAnonymousData(...args),
  createMergeClaim: (...args: unknown[]) => mockCreateMergeClaim(...args),
}));
jest.mock('../../services/recording', () => ({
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

/** A claim left by an earlier launch: bound to perm-b, minted from anon-a. */
function storeClaim(origin: string = encodeClaimOrigin('tok', 'anon-a')): void {
  mockSecure.set(CLAIM_KEY, 'tok');
  mockSecure.set(DESTINATION_KEY, 'perm-b');
  mockSecure.set(SOURCE_KEY, 'anon-a');
  mockSecure.set(ORIGIN_KEY, origin);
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
  mockSecure.clear();
  mockOrder.length = 0;
  mockDroppedWrites.clear();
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
    expect(mockOrder.indexOf('adopt merged')).toBeLessThan(mockOrder.indexOf(`remove ${CLAIM_KEY}`));
    expect(mockOrder).toContain(`remove ${ORIGIN_KEY}`);
    expect([...mockSecure.keys()]).toEqual([]);
    expect(mergedTakeWarnings()).toEqual([]);
  });

  it('re-owns nothing when the origin record is another claim’s, and says so', async () => {
    storeClaim(encodeClaimOrigin('older-token', 'anon-old'));
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'merged',
    });

    expect(mockAdoptMergedTakes).not.toHaveBeenCalled();
    expect(mergedTakeWarnings()).toEqual([
      ['merged takes not re-owned', expect.objectContaining({ tags: { flow: 'mergedTakeOwner', reason: 'no-source' } })],
    ]);
    expect(mockSecure.has(CLAIM_KEY)).toBe(false);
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
    expect(mockSecure.has(CLAIM_KEY)).toBe(false);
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
    expect(mockSecure.get(ORIGIN_KEY)).toBe(encodeClaimOrigin('tok', 'anon-a'));
  });
});

describe('a sign-in into an existing account that carries the anonymous journal', () => {
  it('mints with an origin record, stamps ownerless takes before the switch, and re-owns takes after the redeem', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);

    expect(mockAdoptOwnerlessTakesFor.mock.calls).toEqual([['anon-a']]);
    expect(mockAdoptMergedTakes.mock.calls).toEqual([[PAIR]]);
    const at = (step: string) => mockOrder.indexOf(step);
    expect(at(`set ${ORIGIN_KEY}`)).toBeLessThan(at('adopt ownerless'));
    expect(at('adopt ownerless')).toBeLessThan(at('switch'));
    expect(at('switch')).toBeLessThan(at('adopt merged'));
    expect(at('adopt merged')).toBeLessThan(mockOrder.lastIndexOf(`remove ${CLAIM_KEY}`));
    expect([...mockSecure.keys()]).toEqual([]);
  });

  // The record only matters to a LATER launch, and every way it can fail reads as "no source"
  // there, which re-owns nothing. Refusing the sign-in over it would trade a merge that works for
  // takes that would have been re-ownable after a relaunch.
  it('signs in anyway when the origin record does not persist, and re-owns from the ledger', async () => {
    existingAccountSignIn();
    mockDroppedWrites.add(ORIGIN_KEY);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);

    expect(mockSecure.has(ORIGIN_KEY)).toBe(false);
    expect(mergedTakeWarnings()).toEqual([
      [
        'merge claim origin was not persisted',
        expect.objectContaining({
          tags: { flow: 'mergedTakeOwner', reason: 'origin-not-persisted' },
        }),
      ],
    ]);
    // This process minted the claim, so the ledger still proves the source for its own redeem.
    expect(mockAdoptMergedTakes.mock.calls).toEqual([[PAIR]]);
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
    expect(mockSecure.has(CLAIM_KEY)).toBe(false);
  });
});
