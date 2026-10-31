/**
 * The account-erasure path of supabase/auth.ts, driven for real (GOO-550).
 *
 * auth.ts was outside the coverage gate, and until this suite nothing reached deleteAccount(),
 * purgeOwnAudio() or eraseClaimedAnonymousAccounts(): the launch privacy claims rest on code
 * that only a static contract (deleteAccountPinningContract.test.ts) watched. Here only the
 * edges are mocked — the Supabase client, SecureStore, the native Google module and the
 * modules auth.ts imports for sign-in — and the claim gate, the claim store and every decision
 * run for real. The residue arithmetic itself is pinned in audioPurgeOutcome.test.ts.
 */
import { parsePendingClaims, serializePendingClaims, type PendingMergeClaim } from '../../services/pendingMergeClaims';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const UID = 'perm-b';
/** GOO-1046: delete_account's form that also answers the provider statuses. */
const WITH_PROVIDERS = { p_with_providers: true };
const CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';

const mockNative = new Map<string, string>();
/** SecureStore reads that throw, as a locked or corrupt keychain does. */
const mockNativeReadThrows = { value: false };
const mockGoogleSignOut = jest.fn();
const mockList = jest.fn();
const mockRemove = jest.fn();
/** Every RPC sent: its name, arguments and the expected-caller header it carried. */
const mockRpcCalls: { name: string; args: unknown; caller: string | null }[] = [];
const mockRpcResults = new Map<string, { data: unknown; error: unknown }>();
/** Answers taken one per call, ahead of mockRpcResults: a call that is retried answers differently. */
const mockRpcQueue = new Map<string, { data: unknown; error: unknown }[]>();
const mockSupabase = {
  auth: { getSession: jest.fn(), signOut: jest.fn() },
  storage: { from: () => ({ list: mockList, remove: mockRemove }) },
  rpc: (name: string, args?: unknown) => {
    let caller: string | null = null;
    const result = () => mockRpcQueue.get(name)?.shift() ?? mockRpcResults.get(name) ?? { data: null, error: null };
    const builder = {
      setHeader: (header: string, value: string) => {
        if (header === EXPECTED_CALLER_HEADER) caller = value;
        return builder;
      },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        mockRpcCalls.push({ name, args, caller });
        return Promise.resolve(result()).then(resolve, reject);
      },
    };
    return builder;
  },
  from: jest.fn(),
};

jest.mock('expo-apple-authentication', () => ({ AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 } }));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { signOut: () => mockGoogleSignOut() },
  isSuccessResponse: () => false,
  statusCodes: {},
}));
jest.mock('@sentry/react-native', () => ({ captureException: () => {}, captureMessage: () => {} }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
  setItemAsync: async (key: string, value: string) => {
    mockNative.set(key, value);
  },
  getItemAsync: async (key: string) => {
    if (mockNativeReadThrows.value) throw new Error('keystore');
    return mockNative.get(key) ?? null;
  },
  deleteItemAsync: async (key: string) => {
    mockNative.delete(key);
  },
}));
jest.mock('../config', () => ({ supabase: mockSupabase }));
/** The PostHog flush-and-reset, recorded in the same timeline as the RPCs (GOO-867). */
const mockFlushAndResetPostHog = jest.fn(async () => {
  mockRpcCalls.push({ name: 'posthog:flushAndReset', args: undefined, caller: null });
});
jest.mock('../../services/posthog', () => ({
  flushAndResetPostHog: () => mockFlushAndResetPostHog(),
}));
jest.mock('../journal', () => ({ claimAnonymousData: jest.fn(), createMergeClaim: jest.fn() }));
const mockForgetOnboarding = jest.fn(async () => {});
jest.mock('../../services/onboardingReset', () => ({ forgetOnboarding: () => mockForgetOnboarding() }));
const mockClearTrialNotices = jest.fn(async (_uid: string) => {});
jest.mock('../../services/trialNotices', () => ({ clearTrialNotices: (uid: string) => mockClearTrialNotices(uid) }));
jest.mock('../../services/recording', () => ({
  holdRecordingForSignIn: jest.fn(),
  pendingTakeCount: jest.fn(),
  adoptMergedTakes: jest.fn(),
  adoptOwnerlessTakesFor: jest.fn(),
  consentWaitingTakeCount: jest.fn(),
}));

type Auth = typeof import('../auth');

/** A fresh auth.ts: its claim gate is per process. */
function loadAuth(): Auth {
  let auth!: Auth;
  jest.isolateModules(() => {
    auth = require('../auth');
  });
  return auth;
}

function claim(token: string, destination = UID): PendingMergeClaim {
  return { token, sourceUid: `anon-${token}`, destination, mintedAt: Date.now() };
}

function storeClaims(claims: readonly PendingMergeClaim[]): void {
  mockNative.set(CLAIMS_KEY, serializePendingClaims(claims));
}

function storedTokens(): string[] {
  return parsePendingClaims(mockNative.get(CLAIMS_KEY) ?? null).map((c) => c.token);
}

function objects(count: number): { name: string }[] {
  return Array.from({ length: count }, (_, i) => ({ name: `take-${i}.wav` }));
}

/** The RPCs sent, without the PostHog step recorded beside them. */
function rpcCalls(): typeof mockRpcCalls {
  return mockRpcCalls.filter((c) => !c.name.startsWith('posthog:'));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNative.clear();
  mockNativeReadThrows.value = false;
  mockRpcCalls.length = 0;
  mockRpcResults.clear();
  mockRpcQueue.clear();
  mockSupabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: UID } } }, error: null });
  mockSupabase.auth.signOut.mockResolvedValue({ error: null });
  mockList.mockResolvedValue({ data: [], error: null });
  mockRemove.mockResolvedValue({ error: null });
  mockRpcResults.set('delete_account', { data: 0, error: null });
});

describe('deleteAccount', () => {
  // GOO-1108 and goodparts-auq: onboarding's saved step, finished flag, answers and first-completion
  // handoff go with the account, and only once it is gone, so the app reopens on onboarding.
  it('forgets onboarding once the account is deleted, and never before', async () => {
    const auth = loadAuth();
    await expect(auth.deleteAccount({ uid: 'someone-else', anonymous: false })).rejects.toBeInstanceOf(auth.AccountSessionChangedError);
    mockRpcResults.set('delete_account', { data: null, error: new Error('server down') });
    await expect(loadAuth().deleteAccount()).rejects.toThrow('server down');
    expect(mockForgetOnboarding).not.toHaveBeenCalled();

    mockRpcResults.set('delete_account', { data: 0, error: null });
    await loadAuth().deleteAccount();
    expect(mockForgetOnboarding).toHaveBeenCalledTimes(1);
  });

  // goodparts-auq: a deletion whose audio purge could not confirm itself is still a deletion.
  it('forgets onboarding after a partial deletion too', async () => {
    mockList.mockResolvedValue({ data: null, error: new Error('storage down') });
    const outcome = await loadAuth().deleteAccount();
    expect(outcome.audio.kind).not.toBe('confirmed');
    expect(mockForgetOnboarding).toHaveBeenCalledTimes(1);
  });

  // GOO-1151: the trial notices' shown flags are keyed by the uid; none outlives the account.
  it('clears the deleted account\'s trial notice flags once it is gone, and never before', async () => {
    mockRpcResults.set('delete_account', { data: null, error: new Error('server down') });
    await expect(loadAuth().deleteAccount()).rejects.toThrow('server down');
    expect(mockClearTrialNotices).not.toHaveBeenCalled();

    mockRpcResults.set('delete_account', { data: 0, error: null });
    await loadAuth().deleteAccount();
    expect(mockClearTrialNotices).toHaveBeenCalledTimes(1);
    expect(mockClearTrialNotices).toHaveBeenCalledWith(UID);
  });


  it('refuses to run without a session, and sends nothing', async () => {
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(loadAuth().deleteAccount()).rejects.toThrow('No account session to delete');
    expect(mockList).not.toHaveBeenCalled();
    expect(rpcCalls()).toEqual([]);
  });

  it('refuses a session that holds another account than the one confirmed, and touches nothing (GOO-525)', async () => {
    const auth = loadAuth();
    await expect(auth.deleteAccount({ uid: 'someone-else', anonymous: false })).rejects.toBeInstanceOf(auth.AccountSessionChangedError);
    expect(mockList).not.toHaveBeenCalled();
    expect(rpcCalls()).toEqual([]);
    expect(mockSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('refuses the same uid once linkIdentity has upgraded an anonymous session in place', async () => {
    // Confirmed as an anonymous journal ("Delete My Data"); the session is now permanent.
    const auth = loadAuth();
    await expect(auth.deleteAccount({ uid: UID, anonymous: true })).rejects.toBeInstanceOf(
      auth.AccountSessionChangedError,
    );
    expect(mockList).not.toHaveBeenCalled();
    expect(rpcCalls()).toEqual([]);
  });

  it('goes ahead for an anonymous session confirmed as one', async () => {
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: UID, is_anonymous: true } } },
      error: null,
    });
    await loadAuth().deleteAccount({ uid: UID, anonymous: true });
    expect(rpcCalls()).toEqual([{ name: 'delete_account', args: WITH_PROVIDERS, caller: UID }]);
  });

  it('goes ahead when the session still holds the confirmed account', async () => {
    const outcome = await loadAuth().deleteAccount({ uid: UID, anonymous: false });
    expect(rpcCalls()).toEqual([{ name: 'delete_account', args: WITH_PROVIDERS, caller: UID }]);
    expect(outcome).toMatchObject({ audio: { kind: 'confirmed' } });
  });

  it('purges audio, deletes the account pinned to the captured uid, signs out, and reports it confirmed', async () => {
    mockList.mockResolvedValueOnce({ data: objects(2), error: null });

    const outcome = await loadAuth().deleteAccount();

    expect(mockRemove).toHaveBeenCalledWith([`${UID}/take-0.wav`, `${UID}/take-1.wav`]);
    expect(rpcCalls()).toEqual([{ name: 'delete_account', args: WITH_PROVIDERS, caller: UID }]);
    expect(mockGoogleSignOut).toHaveBeenCalled();
    expect(mockSupabase.auth.signOut).toHaveBeenCalled();
    expect(outcome).toEqual({
      audio: { kind: 'confirmed' },
      outstandingArtifacts: 0,
      residueKnown: true,
      providerCopiesUnconfirmed: false,
    });
  });

  it('keeps listing from the first slot until a page comes back short', async () => {
    mockList
      .mockResolvedValueOnce({ data: objects(100), error: null })
      .mockResolvedValueOnce({ data: objects(3), error: null });

    const outcome = await loadAuth().deleteAccount();

    expect(mockList).toHaveBeenCalledTimes(2);
    for (const [, options] of mockList.mock.calls) expect(options).toEqual({ limit: 100, offset: 0 });
    expect(outcome.audio).toEqual({ kind: 'confirmed' });
  });

  it('stops at the page ceiling and says more remain', async () => {
    mockList.mockResolvedValue({ data: objects(100), error: null });
    const outcome = await loadAuth().deleteAccount();
    expect(mockList).toHaveBeenCalledTimes(100);
    expect(outcome.audio).toEqual({ kind: 'unconfirmed', reason: 'page-limit' });
  });

  it.each([
    ['list-failed', () => mockList.mockResolvedValue({ data: null, error: new Error('403') })],
    [
      'remove-failed',
      () => {
        mockList.mockResolvedValue({ data: objects(1), error: null });
        mockRemove.mockResolvedValue({ error: new Error('denied') });
      },
    ],
    ['threw', () => mockList.mockRejectedValue(new Error('offline'))],
  ])('reports %s audio as unconfirmed and still deletes the account', async (reason, arrange) => {
    arrange();
    const outcome = await loadAuth().deleteAccount();
    expect(outcome.audio).toEqual({ kind: 'unconfirmed', reason });
    expect(rpcCalls().map((c) => c.name)).toEqual(['delete_account']);
  });

  it('flushes and resets PostHog before delete_account, so nothing recreates the erased person (GOO-867)', async () => {
    await loadAuth().deleteAccount();
    expect(mockRpcCalls.map((c) => c.name)).toEqual(['posthog:flushAndReset', 'delete_account']);
  });

  it('leaves PostHog alone when the deletion is refused before it starts', async () => {
    const auth = loadAuth();
    await expect(auth.deleteAccount({ uid: 'someone-else', anonymous: false })).rejects.toBeInstanceOf(
      auth.AccountSessionChangedError,
    );
    expect(mockFlushAndResetPostHog).not.toHaveBeenCalled();
  });

  it('fails when delete_account fails, and does not sign out', async () => {
    mockRpcResults.set('delete_account', { data: null, error: new Error('rpc down') });
    await expect(loadAuth().deleteAccount()).rejects.toThrow('rpc down');
    expect(mockSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('still reports the deletion when the local sign-out fails afterwards', async () => {
    mockGoogleSignOut.mockImplementation(() => {
      throw new Error('not signed in to Google');
    });
    mockSupabase.auth.signOut.mockResolvedValue({ error: new Error('offline') });
    await expect(loadAuth().deleteAccount()).resolves.toMatchObject({ residueKnown: true });
  });

  it('treats a delete_account that returns nothing as unknown residue', async () => {
    mockRpcResults.set('delete_account', { data: null, error: null });
    await expect(loadAuth().deleteAccount()).resolves.toMatchObject({ outstandingArtifacts: 0, residueKnown: false });
  });

  it('carries the server residue count through', async () => {
    mockRpcResults.set('delete_account', { data: 2, error: null });
    await expect(loadAuth().deleteAccount()).resolves.toMatchObject({ outstandingArtifacts: 2, residueKnown: true });
  });

  it('reads the residue and an unconfirmed provider copy from the new form (GOO-1046)', async () => {
    mockRpcResults.set('delete_account', {
      data: { residue: 1, providers: { provider_transcript: { status: 'requested_unconfirmed', count: 1 } } },
      error: null,
    });
    await expect(loadAuth().deleteAccount()).resolves.toMatchObject({
      outstandingArtifacts: 1,
      residueKnown: true,
      providerCopiesUnconfirmed: true,
    });
  });

  it('falls back to the no-argument form, pinned, on a database without the new one', async () => {
    mockRpcQueue.set('delete_account', [
      { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } },
      { data: 3, error: null },
    ]);
    await expect(loadAuth().deleteAccount()).resolves.toMatchObject({
      outstandingArtifacts: 3,
      providerCopiesUnconfirmed: false,
    });
    expect(rpcCalls()).toEqual([
      { name: 'delete_account', args: WITH_PROVIDERS, caller: UID },
      { name: 'delete_account', args: undefined, caller: UID },
    ]);
  });

  it('does not fall back on any other error', async () => {
    mockRpcResults.set('delete_account', { data: null, error: { message: 'session_mismatch', code: 'P0001' } });
    await expect(loadAuth().deleteAccount()).rejects.toMatchObject({ code: 'P0001' });
    expect(rpcCalls().filter((c) => c.name === 'delete_account')).toHaveLength(1);
  });
});

describe('deleteAccount erasing the anonymous accounts owed to it', () => {
  it('presents only this account’s claims, pinned to its uid, and clears the tokens the server erased', async () => {
    storeClaims([claim('mine'), claim('gone'), claim('other', 'someone-else')]);
    mockRpcResults.set('delete_claimed_anonymous_accounts', {
      data: [
        { token: 'mine', status: 'deleted', artifacts: 1 },
        { token: 'gone', status: 'absent' },
      ],
      error: null,
    });
    mockRpcResults.set('delete_account', { data: null, error: null });

    const outcome = await loadAuth().deleteAccount();

    expect(mockRpcCalls[0]).toEqual({
      name: 'delete_claimed_anonymous_accounts',
      args: { p_tokens: ['mine', 'gone'] },
      caller: UID,
    });
    expect(storedTokens()).toEqual(['other']);
    // No count from delete_account, so the claim artifacts are the best answer, and still unknown.
    expect(outcome).toMatchObject({ outstandingArtifacts: 1, residueKnown: false });
  });

  it('keeps a retained token, the device’s only handle on that journal, and reports the residue unknown', async () => {
    storeClaims([claim('kept')]);
    mockRpcResults.set('delete_claimed_anonymous_accounts', {
      data: [{ token: 'kept', status: 'retained', artifacts: 0 }],
      error: null,
    });
    const outcome = await loadAuth().deleteAccount();
    expect(storedTokens()).toEqual(['kept']);
    expect(outcome.residueKnown).toBe(false);
  });

  it('sends nothing when no claim is owed here, and that counts as known', async () => {
    storeClaims([claim('other', 'someone-else')]);
    const outcome = await loadAuth().deleteAccount();
    expect(rpcCalls().map((c) => c.name)).toEqual(['delete_account']);
    expect(outcome.residueKnown).toBe(true);
  });

  it.each([
    ['the erase RPC fails', { data: null, error: new Error('down') }],
    ['the reply cannot be parsed', { data: { unexpected: true }, error: null }],
  ])('keeps every token and reports the residue unknown when %s', async (_label, result) => {
    storeClaims([claim('mine')]);
    mockRpcResults.set('delete_claimed_anonymous_accounts', result);
    const outcome = await loadAuth().deleteAccount();
    expect(storedTokens()).toEqual(['mine']);
    expect(outcome.residueKnown).toBe(false);
    expect(rpcCalls().map((c) => c.name)).toContain('delete_account');
  });

  it('reports the residue unknown when the claim store cannot be read, and still deletes', async () => {
    mockNativeReadThrows.value = true;
    const outcome = await loadAuth().deleteAccount();
    expect(outcome.residueKnown).toBe(false);
    expect(rpcCalls().map((c) => c.name)).toEqual(['delete_account']);
  });
});
