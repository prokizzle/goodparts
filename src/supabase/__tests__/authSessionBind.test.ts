/**
 * Where supabase/auth.ts binds a freshly minted session to the app (GOO-855 PR2): after
 * linkIdentity, in signInWithoutClaim, in switchAndRedeemClaim before the claim is bound or
 * redeemed, after a superseded flow's late successful link, and after a failed switch that left a
 * permanent session live (carrying or not). bindMintedSession itself is
 * mocked (sessionBind.test.ts covers it); this pins which session and evidence each site hands it,
 * and the one refresh a sign-in owes once it has settled, for the store's next bootstrap to start
 * (bindRefreshAfterBootstrap.test.ts covers that start).
 *
 * Same harness as authEdgeCases.test.ts.
 */
import { UNBOUND_CLAIM_DESTINATION } from '../../services/pendingClaimRedemption';
import { parsePendingClaims } from '../../services/pendingMergeClaims';

const CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';
const ANON = { id: 'anon-a', is_anonymous: true, user_metadata: {} };
const PERM = { id: 'perm-b', is_anonymous: false, user_metadata: { full_name: 'B' } };
const LINKED_SESSION = { access_token: 'linked-access', user: PERM };
const SIGNED_SESSION = { access_token: 'signed-access', user: PERM };
const SIGN_IN_STEP_TIMEOUT_MS = 20_000;

const mockNative = new Map<string, string>();
const mockCaptureMessage = jest.fn();
const mockCaptureException = jest.fn();
const mockAppleToken = jest.fn();
const mockGoogleToken = jest.fn();
const mockClaimAnonymousData = jest.fn();
const mockCreateMergeClaim = jest.fn();
const mockBind = jest.fn();
const mockOweRefresh = jest.fn();
const mockOrder: string[] = [];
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

jest.mock('../nativeIdentityTokens', () => {
  class AuthCancelledError extends Error {}
  return {
    AuthCancelledError,
    appleToken: () => mockAppleToken(),
    googleToken: () => mockGoogleToken(),
  };
});
jest.mock('../sessionBind', () => ({
  bindMintedSession: (...a: unknown[]) => mockBind(...a),
  oweBoundSessionRefresh: (...a: unknown[]) => mockOweRefresh(...a),
}));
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
  getItemAsync: async (key: string) => mockNative.get(key) ?? null,
  deleteItemAsync: async (key: string) => {
    mockNative.delete(key);
  },
}));
jest.mock('../config', () => ({ supabase: mockSupabase }));
// accountDeletion clears onboarding progress (GOO-1108), which reads AsyncStorage.
jest.mock('../../services/onboardingProgress', () => ({ clearOnboardingProgress: jest.fn(async () => {}) }));
jest.mock('../journal', () => ({
  claimAnonymousData: (...a: unknown[]) => mockClaimAnonymousData(...a),
  createMergeClaim: (...a: unknown[]) => mockCreateMergeClaim(...a),
}));
jest.mock('../../services/recording', () => ({
  holdRecordingForSignIn: () => () => {},
  pendingTakeCount: async () => 0,
  consentWaitingTakeCount: async () => 0,
  adoptMergedTakes: async () => true,
  adoptOwnerlessTakesFor: async () => undefined,
}));

type Auth = typeof import('../auth');

function loadAuth(): Auth {
  let auth!: Auth;
  jest.isolateModules(() => {
    auth = require('../auth');
  });
  return auth;
}

function storedDestination(): string | undefined {
  return parsePendingClaims(mockNative.get(CLAIMS_KEY) ?? null)[0]?.destination;
}

/** An Apple identity that already belongs to perm-b, with `entries` at stake on anon-a. */
function existingAccount(entries: number): void {
  mockAppleToken.mockResolvedValue({ token: 'apple-id-token', fullName: null });
  mockSupabase.auth.linkIdentity.mockResolvedValue({
    data: null,
    error: { code: 'identity_already_exists', message: 'already linked' },
  });
  mockSupabase.from.mockReturnValue({
    select: () => ({ abortSignal: () => Promise.resolve({ count: entries, error: null }) }),
  });
  mockCreateMergeClaim.mockResolvedValue({ token: 'tok', sourceUid: 'anon-a' });
  mockSupabase.auth.signInWithIdToken.mockResolvedValue({
    data: { user: PERM, session: SIGNED_SESSION },
    error: null,
  });
}

const APPLE_EVIDENCE = { provider: 'apple', idToken: 'apple-id-token' };

beforeEach(() => {
  jest.resetAllMocks();
  mockNative.clear();
  mockOrder.length = 0;
  mockBind.mockImplementation(async (_session: unknown, _evidence: unknown, site: string) => {
    mockOrder.push(`bind ${site} (claim ${storedDestination() ?? 'none'})`);
    return 'done';
  });
  mockClaimAnonymousData.mockImplementation(async () => {
    mockOrder.push('redeem');
  });
  mockOweRefresh.mockImplementation(() => {
    mockOrder.push('owe refresh');
  });
  mockSupabase.auth.getSession.mockResolvedValue({ data: { session: { user: ANON } }, error: null });
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: PERM }, error: null });
});

describe('after linkIdentity', () => {
  it('binds the session the link returned, with the Apple id_token as evidence', async () => {
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockBind).toHaveBeenCalledTimes(1);
    expect(mockBind).toHaveBeenCalledWith(LINKED_SESSION, APPLE_EVIDENCE, 'linkIdentity', SIGN_IN_STEP_TIMEOUT_MS);
  });

  it("sends Apple's raw nonce to the link and with the bind evidence (GOO-1000)", async () => {
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', nonce: 'raw-nonce', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.linkIdentity).toHaveBeenCalledWith({ provider: 'apple', token: 'apple-id-token', nonce: 'raw-nonce' });
    expect(mockBind).toHaveBeenCalledWith(
      LINKED_SESSION,
      { ...APPLE_EVIDENCE, nonce: 'raw-nonce' },
      'linkIdentity',
      SIGN_IN_STEP_TIMEOUT_MS,
    );
  });

  it('sends the Google id_token, never its access token', async () => {
    mockGoogleToken.mockResolvedValue({ token: 'google-id-token', accessToken: 'google-access', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    await loadAuth().nativeSignIn('google');
    expect(mockBind).toHaveBeenCalledWith(
      LINKED_SESSION,
      { provider: 'google', idToken: 'google-id-token' },
      'linkIdentity',
      SIGN_IN_STEP_TIMEOUT_MS,
    );
  });

  it('hands over no session when the link response carries none', async () => {
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValueOnce({ data: { user: PERM }, error: null });
    await loadAuth().nativeSignIn('apple');
    mockSupabase.auth.linkIdentity.mockResolvedValueOnce({ data: null, error: null });
    await loadAuth().nativeSignIn('apple');
    expect(mockBind.mock.calls.map((c) => c[0])).toEqual([null, null]);
  });

  it('a bind that fails does not fail the sign-in', async () => {
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    mockBind.mockResolvedValue('failed');
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
  });
});

describe('a link that lands after the flow was superseded', () => {
  /** Starts a flow whose link answers only when released, then supersedes it with a second flow. */
  async function supersededLink(answer: unknown) {
    jest.useFakeTimers();
    mockAppleToken.mockResolvedValueOnce({ token: 'apple-id-token', fullName: 'Synthetic Person' });
    let land!: (v: unknown) => void;
    mockSupabase.auth.linkIdentity.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    const auth = loadAuth();
    const first = auth.nativeSignIn('apple').catch((e: unknown) => e);
    // Just past NATIVE_SIGN_IN_STALE_MS (140s): the second flow supersedes the first, and stays in its sheet.
    await jest.advanceTimersByTimeAsync(141_000);
    mockAppleToken.mockImplementationOnce(() => new Promise(() => {}));
    void auth.nativeSignIn('apple');
    await jest.advanceTimersByTimeAsync(0);
    land(answer);
    await jest.advanceTimersByTimeAsync(0);
    return first;
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  it('binds the session the late link saved, then still stops with the supersession error', async () => {
    const result = await supersededLink({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    expect(result).toMatchObject({ name: 'SignInSupersededError' });
    expect(mockBind).toHaveBeenCalledTimes(1);
    expect(mockBind).toHaveBeenCalledWith(LINKED_SESSION, APPLE_EVIDENCE, 'linkIdentity', SIGN_IN_STEP_TIMEOUT_MS);
    // Nothing else of the superseded flow runs: no account read, no rename, and no refresh while
    // the newer flow is in flight.
    expect(mockSupabase.auth.getUser).not.toHaveBeenCalled();
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signInWithIdToken).not.toHaveBeenCalled();
    expect(mockOweRefresh).not.toHaveBeenCalled();
  });

  it('binds nothing when the late link failed', async () => {
    const result = await supersededLink({ data: null, error: { code: 'identity_already_exists', message: 'already linked' } });
    expect(result).toMatchObject({ name: 'SignInSupersededError' });
    expect(mockBind).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signInWithIdToken).not.toHaveBeenCalled();
  });
});

describe('signInWithoutClaim', () => {
  it('binds the session signInWithIdToken returned', async () => {
    existingAccount(0);
    // No local session: nothing to mint a claim for.
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockBind).toHaveBeenCalledWith(SIGNED_SESSION, APPLE_EVIDENCE, 'signInWithoutClaim', SIGN_IN_STEP_TIMEOUT_MS);
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it("switches into an existing account with Apple's raw nonce (GOO-1000)", async () => {
    existingAccount(0);
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', nonce: 'raw-nonce', fullName: null });
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockSupabase.auth.signInWithIdToken).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'apple', token: 'apple-id-token', nonce: 'raw-nonce' }),
    );
  });

  it('binds nothing when a returned switch error left no permanent session', async () => {
    existingAccount(0);
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null, session: null }, error: failure });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).not.toHaveBeenCalled();
    expect(mockOweRefresh).not.toHaveBeenCalled();
  });

  it('binds the permanent session a switch saved before a listener returned an AuthError, and keeps it', async () => {
    existingAccount(0);
    const liveSession = { access_token: 'live-access', user: PERM };
    const failure = Object.assign(new Error('listener failed'), { name: 'AuthApiError' });
    let switched = false;
    // auth-js saves the session, a listener throws an AuthError, and signInWithIdToken returns it.
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      switched = true;
      return { data: { user: null, session: null }, error: failure };
    });
    mockSupabase.auth.getSession.mockImplementation(async () => ({
      data: { session: switched ? liveSession : null },
      error: null,
    }));
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).toHaveBeenCalledTimes(1);
    expect(mockBind).toHaveBeenCalledWith(liveSession, APPLE_EVIDENCE, 'failedSwitch', SIGN_IN_STEP_TIMEOUT_MS);
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
    expect(mockOweRefresh).toHaveBeenCalledTimes(1);
  });

  /** A switch that saves `liveAfter` over `before` as the live session, then throws as a listener would. */
  function switchSavesThenThrows(liveAfter: unknown, before: unknown, failure: Error): void {
    let switched = false;
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      switched = true;
      throw failure;
    });
    mockSupabase.auth.getSession.mockImplementation(async () => ({
      data: { session: switched ? liveAfter : before },
      error: null,
    }));
  }

  it.each([
    ['the claim mint failed', { user: ANON }],
    ['there was no local session', null],
  ])(
    'binds the permanent session a switch saved before a listener threw, once, when %s, and keeps the error',
    async (_label, before) => {
      existingAccount(0);
      mockCreateMergeClaim.mockRejectedValue(new Error('mint failed'));
      const liveSession = { access_token: 'live-access', user: PERM };
      const failure = new Error('listener threw');
      switchSavesThenThrows(liveSession, before, failure);
      await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
      expect(mockBind).toHaveBeenCalledTimes(1);
      expect(mockBind).toHaveBeenCalledWith(liveSession, APPLE_EVIDENCE, 'failedSwitch', SIGN_IN_STEP_TIMEOUT_MS);
      expect(mockClaimAnonymousData).not.toHaveBeenCalled();
    },
  );

  it('binds nothing when the throwing switch left no permanent session, and keeps the error', async () => {
    existingAccount(0);
    mockCreateMergeClaim.mockRejectedValue(new Error('mint failed'));
    const failure = new Error('switch threw');
    switchSavesThenThrows({ user: ANON }, { user: ANON }, failure);
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).not.toHaveBeenCalled();
  });
});

describe('switchAndRedeemClaim', () => {
  it('binds the switched session before the claim is bound to it or redeemed', async () => {
    existingAccount(2);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockBind).toHaveBeenCalledTimes(1);
    expect(mockBind).toHaveBeenCalledWith(SIGNED_SESSION, APPLE_EVIDENCE, 'switchAndRedeemClaim', SIGN_IN_STEP_TIMEOUT_MS);
    expect(mockOrder).toEqual([
      `bind switchAndRedeemClaim (claim ${UNBOUND_CLAIM_DESTINATION})`,
      'redeem',
      'owe refresh',
    ]);
  });

  it('a bind that is refused still redeems the claim', async () => {
    existingAccount(2);
    mockBind.mockResolvedValue('refused');
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockClaimAnonymousData).toHaveBeenCalledTimes(1);
  });
});

describe('failedSwitchError', () => {
  it('binds the live permanent session a failed switch left behind', async () => {
    existingAccount(2);
    const liveSession = { access_token: 'live-access', user: { id: 'perm-other', is_anonymous: false } };
    let switched = false;
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      switched = true;
      return { data: { user: null, session: null }, error: new Error('listener threw') };
    });
    mockSupabase.auth.getSession.mockImplementation(async () => ({
      data: { session: switched ? liveSession : { user: ANON } },
      error: null,
    }));
    await expect(loadAuth().nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataMergeDeferredError' });
    expect(mockBind).toHaveBeenCalledTimes(1);
    expect(mockBind).toHaveBeenCalledWith(liveSession, APPLE_EVIDENCE, 'failedSwitch', SIGN_IN_STEP_TIMEOUT_MS);
    expect(mockOrder).toEqual(['bind failedSwitch (claim perm-other)', 'owe refresh']);
  });

  it('does not bind when the session never left the anonymous account', async () => {
    existingAccount(2);
    const failure = new Error('switch refused');
    mockSupabase.auth.signInWithIdToken.mockResolvedValue({ data: { user: null, session: null }, error: failure });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).not.toHaveBeenCalled();
  });
});

describe('a failed switch from an empty account (carrying=false)', () => {
  /** A switch that saves `liveAfter` as the live session, then throws as a listener would. */
  function switchThatThrows(liveAfter: unknown, failure: Error): void {
    existingAccount(0);
    let switched = false;
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      switched = true;
      throw failure;
    });
    mockSupabase.auth.getSession.mockImplementation(async () => ({
      data: { session: switched ? liveAfter : { user: ANON } },
      error: null,
    }));
  }

  it('binds the permanent session the switch saved before a listener threw, once, and keeps the error', async () => {
    const liveSession = { access_token: 'live-access', user: PERM };
    const failure = new Error('listener threw');
    switchThatThrows(liveSession, failure);
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).toHaveBeenCalledTimes(1);
    expect(mockBind).toHaveBeenCalledWith(liveSession, APPLE_EVIDENCE, 'failedSwitch', SIGN_IN_STEP_TIMEOUT_MS);
    // The empty account's claim is still dropped, before the bind; no redemption.
    expect(mockOrder).toEqual(['bind failedSwitch (claim none)', 'owe refresh']);
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it.each([
    ['the session never left the anonymous account', { user: ANON }],
    ['there is no live session', null],
    ['the live session is anonymous', { access_token: 'other-anon', user: { id: 'anon-z', is_anonymous: true } }],
  ])('binds nothing when %s', async (_label, liveAfter) => {
    const failure = new Error('switch refused');
    switchThatThrows(liveAfter, failure);
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).not.toHaveBeenCalled();
    expect(storedDestination()).toBeUndefined();
  });

  it('binds nothing when the live session cannot be read, and keeps the error', async () => {
    existingAccount(0);
    const failure = new Error('switch refused');
    let switched = false;
    mockSupabase.auth.signInWithIdToken.mockImplementation(async () => {
      switched = true;
      throw failure;
    });
    mockSupabase.auth.getSession.mockImplementation(async () => {
      if (switched) throw new Error('lock');
      return { data: { session: { user: ANON } }, error: null };
    });
    await expect(loadAuth().nativeSignIn('apple')).rejects.toBe(failure);
    expect(mockBind).not.toHaveBeenCalled();
  });
});

describe('isNativeSignInActive', () => {
  it('is true only while a native sign-in is running', async () => {
    const auth = loadAuth();
    expect(auth.isNativeSignInActive()).toBe(false);
    let resolveSheet!: (v: unknown) => void;
    mockAppleToken.mockImplementation(() => new Promise((resolve) => (resolveSheet = resolve)));
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    const flow = auth.nativeSignIn('apple');
    expect(auth.isNativeSignInActive()).toBe(true);
    resolveSheet({ token: 'apple-id-token', fullName: null });
    await flow;
    expect(auth.isNativeSignInActive()).toBe(false);
  });
});

describe('the refresh after a bind', () => {
  it('is owed once, after the whole sign-in has settled, and never started by the sign-in', async () => {
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', fullName: 'Synthetic Person' });
    mockSupabase.auth.linkIdentity.mockResolvedValue({
      data: { user: { ...PERM, user_metadata: {} }, session: LINKED_SESSION },
      error: null,
    });
    mockSupabase.auth.updateUser.mockImplementation(async () => {
      mockOrder.push('updateUser');
      return { data: { user: PERM }, error: null };
    });
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockOweRefresh).toHaveBeenCalledTimes(1);
    expect(mockOweRefresh).toHaveBeenCalledWith(LINKED_SESSION, 'linkIdentity');
    expect(mockOrder).toEqual(['bind linkIdentity (claim none)', 'updateUser', 'owe refresh']);
  });

  // The sign-in only records the refresh; it never calls refreshSession, so a refresh that would
  // hang cannot hold the auth lock against anything in this flow. The store's next bootstrap starts
  // it after its own reads: bindRefreshAfterBootstrap.test.ts.
  it('is owed only after the sign-in and the redemption inside its flow have settled', async () => {
    existingAccount(2);
    const auth = loadAuth();
    const onAnonymousClaimed = jest.fn(async () => {
      mockOrder.push('claimed');
    });
    await expect(auth.nativeSignIn('apple', { onAnonymousClaimed })).resolves.toEqual(PERM);
    expect(mockOrder).toEqual([
      `bind switchAndRedeemClaim (claim ${UNBOUND_CLAIM_DESTINATION})`,
      'redeem',
      'claimed',
      'owe refresh',
    ]);
    expect(mockOweRefresh).toHaveBeenCalledWith(SIGNED_SESSION, 'switchAndRedeemClaim');
    expect(mockOweRefresh).toHaveBeenCalledTimes(1);
  });

  it.each(['absent', 'skipped', 'refused', 'failed'])('is not started after a bind that settled as %s', async (outcome) => {
    mockAppleToken.mockResolvedValue({ token: 'apple-id-token', fullName: null });
    mockSupabase.auth.linkIdentity.mockResolvedValue({ data: { user: PERM, session: LINKED_SESSION }, error: null });
    mockBind.mockResolvedValue(outcome);
    await expect(loadAuth().nativeSignIn('apple')).resolves.toEqual(PERM);
    expect(mockOweRefresh).not.toHaveBeenCalled();
  });

  it('is left to the next auto-refresh when a newer sign-in superseded the flow that bound', async () => {
    jest.useFakeTimers();
    try {
      existingAccount(0);
      mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
      // The first flow's bind outlasts the stale window, so a second flow supersedes it.
      mockBind.mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve('done'), 150_000)),
      );
      const auth = loadAuth();
      const first = auth.nativeSignIn('apple').catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(141_000);
      let openSheet!: (v: unknown) => void;
      mockAppleToken.mockImplementationOnce(() => new Promise((resolve) => (openSheet = resolve)));
      mockSupabase.auth.linkIdentity.mockResolvedValueOnce({ data: { user: PERM, session: LINKED_SESSION }, error: null });
      const second = auth.nativeSignIn('apple');
      await jest.advanceTimersByTimeAsync(9_000);
      await expect(first).resolves.toMatchObject({ name: 'SignInSupersededError' });
      // The newer flow is still in its sheet: the superseded flow owes nothing.
      expect(mockOweRefresh).not.toHaveBeenCalled();
      openSheet({ token: 'apple-id-token', fullName: null });
      await expect(second).resolves.toEqual(PERM);
      expect(mockOweRefresh).toHaveBeenCalledTimes(1);
      expect(mockOweRefresh).toHaveBeenCalledWith(LINKED_SESSION, 'linkIdentity');
    } finally {
      jest.useRealTimers();
    }
  });
});
