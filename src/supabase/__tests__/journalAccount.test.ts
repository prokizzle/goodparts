/**
 * The account-level Supabase calls of journalAccount.ts (GOO-743): push and Live Activity tokens,
 * the profile read, and the merge-claim mint and redemption. Only the Supabase client and the
 * session read are faked; expectedCaller and the error mapping run for real.
 */
import { createFakeSupabase, rpc, table, opArgs } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
// A getter: the static import below is hoisted above mockFake's initialisation, so the client
// must be read when the module under test first touches it, not when the factory runs.
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));

import {
  registerPushToken,
  registerLiveActivityToken,
  loadProfile,
  createMergeClaim,
  claimAnonymousData,
} from '../journalAccount';

const PG_ERROR = { message: 'permission denied', code: '42501', details: null, hint: 'check RLS' };
const PG_ERROR_TEXT = 'permission denied [code=42501 hint=check RLS]';

/** Make the next session read resolve to `uid`, as the real requireSupabaseSession does. */
function sessionResolvesTo(uid: string): void {
  jest.spyOn(mockFake, 'requireSession').mockImplementationOnce(async () => uid as never);
}

/** Make the next session read abort `controller` while it is pending, as a caller giving up would. */
function abortDuringSessionRead(controller: AbortController): void {
  jest.spyOn(mockFake, 'requireSession').mockImplementationOnce(async () => {
    controller.abort();
    return 'anon-uid' as never;
  });
}

beforeEach(() => {
  mockFake.reset();
  jest.restoreAllMocks();
});

describe('registerPushToken', () => {
  it('sends only the token and platform; the owner comes from auth.uid() server-side', async () => {
    await registerPushToken('ExponentPushToken[abc]', 'ios');

    expect(mockFake.calls).toHaveLength(1);
    const [call] = mockFake.calls;
    expect(call).toMatchObject({ kind: 'rpc', target: 'register_push_token' });
    expect(call.args).toEqual([{ p_token: 'ExponentPushToken[abc]', p_platform: 'ios' }]);
    expect(call.ops).toEqual([]);
  });

  it('throws the Postgrest error with its diagnostics when the RPC fails', async () => {
    mockFake.on(rpc('register_push_token'), { error: PG_ERROR });

    await expect(registerPushToken('tok', 'android')).rejects.toThrow(PG_ERROR_TEXT);
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(registerPushToken('tok', 'ios')).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('registerLiveActivityToken', () => {
  it('sends the card token alone to its own RPC, distinct from the device token', async () => {
    await registerLiveActivityToken('la-token');

    expect(mockFake.calls).toHaveLength(1);
    expect(mockFake.calls[0]).toMatchObject({
      kind: 'rpc',
      target: 'register_live_activity_token',
      args: [{ p_token: 'la-token' }],
    });
  });

  it('throws the mapped error when the RPC fails', async () => {
    mockFake.on(rpc('register_live_activity_token'), { error: { message: 'boom' } });

    await expect(registerLiveActivityToken('la-token')).rejects.toThrow(/^boom$/);
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(registerLiveActivityToken('la-token')).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('loadProfile', () => {
  it('reads the own profile row (RLS scopes it) as a single optional row', async () => {
    mockFake.on(table('profiles'), { data: { trial_entries_used: 3, subscription_status: 'active' } });

    await expect(loadProfile()).resolves.toEqual({ trialEntriesUsed: 3, subscriptionStatus: 'active' });
    const [call] = mockFake.calls;
    expect(call).toMatchObject({ kind: 'from', target: 'profiles' });
    expect(opArgs(call, 'select')).toEqual(['trial_entries_used,subscription_status']);
    expect(call.ops.map(([m]) => m)).toEqual(['select', 'maybeSingle']);
  });

  it('treats a missing profile row as a fresh trial with no subscription', async () => {
    await expect(loadProfile()).resolves.toEqual({ trialEntriesUsed: 0, subscriptionStatus: null });
  });

  it('treats a null trial count and null status as zero and none', async () => {
    mockFake.on(table('profiles'), { data: { trial_entries_used: null, subscription_status: null } });

    await expect(loadProfile()).resolves.toEqual({ trialEntriesUsed: 0, subscriptionStatus: null });
  });

  it('throws the mapped error when the read fails', async () => {
    mockFake.on(table('profiles'), { error: PG_ERROR });

    await expect(loadProfile()).rejects.toThrow(PG_ERROR_TEXT);
  });
});

describe('createMergeClaim', () => {
  it('returns the minted token with the uid from the same session read that authorised it (GOO-523)', async () => {
    sessionResolvesTo('anon-uid');
    mockFake.on(rpc('create_merge_claim'), { data: 'claim-token' });

    await expect(createMergeClaim()).resolves.toEqual({ token: 'claim-token', sourceUid: 'anon-uid' });
    const [call] = mockFake.calls;
    expect(call).toMatchObject({ kind: 'rpc', target: 'create_merge_claim', args: [] });
    expect(call.ops).toEqual([]);
  });

  it('bounds the request with the caller’s signal when one is given', async () => {
    const controller = new AbortController();
    sessionResolvesTo('anon-uid');
    mockFake.on(rpc('create_merge_claim'), { data: 'claim-token' });

    await createMergeClaim(controller.signal);

    expect(opArgs(mockFake.calls[0], 'abortSignal')).toEqual([controller.signal]);
  });

  it('does not send the mint when the caller gave up during the session read', async () => {
    const controller = new AbortController();
    abortDuringSessionRead(controller);

    await expect(createMergeClaim(controller.signal)).rejects.toThrow(
      'create_merge_claim abandoned before it was sent',
    );
    expect(mockFake.calls).toHaveLength(0);
  });

  it('throws the mapped error when the server refuses the mint (e.g. a non-anonymous session)', async () => {
    mockFake.on(rpc('create_merge_claim'), { error: PG_ERROR });

    await expect(createMergeClaim()).rejects.toThrow(PG_ERROR_TEXT);
  });

  it('refuses a null token rather than returning a claim that cannot be redeemed', async () => {
    await expect(createMergeClaim()).rejects.toThrow('create_merge_claim returned no token');
  });

  it('refuses an empty-string token', async () => {
    mockFake.on(rpc('create_merge_claim'), { data: '' });

    await expect(createMergeClaim()).rejects.toThrow('create_merge_claim returned no token');
  });

  it('refuses a token that is not a string', async () => {
    mockFake.on(rpc('create_merge_claim'), { data: { token: 'x' } });

    await expect(createMergeClaim()).rejects.toThrow('create_merge_claim returned no token');
  });
});

describe('claimAnonymousData', () => {
  it('redeems the token with the destination account named in the expected-caller header (GOO-557)', async () => {
    await claimAnonymousData('claim-token', 'dest-uid');

    const [call] = mockFake.calls;
    expect(call).toMatchObject({ kind: 'rpc', target: 'claim_anonymous_data', args: [{ p_token: 'claim-token' }] });
    expect(call.ops).toEqual([['setHeader', [EXPECTED_CALLER_HEADER, 'dest-uid']]]);
  });

  it('sends no expected-caller header when the caller has no account to state', async () => {
    await claimAnonymousData('claim-token');
    await claimAnonymousData('claim-token', null);

    expect(mockFake.calls).toHaveLength(2);
    for (const call of mockFake.calls) expect(call.ops).toEqual([]);
  });

  it('bounds the request with the signal and still names the destination', async () => {
    const controller = new AbortController();

    await claimAnonymousData('claim-token', 'dest-uid', controller.signal);

    expect(mockFake.calls[0].ops).toEqual([
      ['abortSignal', [controller.signal]],
      ['setHeader', [EXPECTED_CALLER_HEADER, 'dest-uid']],
    ]);
  });

  it('does not send the redemption when the caller gave up during the session read (GOO-523)', async () => {
    const controller = new AbortController();
    abortDuringSessionRead(controller);

    await expect(claimAnonymousData('claim-token', 'dest-uid', controller.signal)).rejects.toThrow(
      'claim_anonymous_data abandoned before it was sent',
    );
    expect(mockFake.calls).toHaveLength(0);
  });

  it('throws the server’s session_mismatch rejection as a mapped error', async () => {
    mockFake.on(rpc('claim_anonymous_data'), { error: { message: 'session_mismatch', code: 'P0001' } });

    await expect(claimAnonymousData('claim-token', 'dest-uid')).rejects.toThrow('session_mismatch [code=P0001]');
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(claimAnonymousData('claim-token', 'dest-uid')).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});
