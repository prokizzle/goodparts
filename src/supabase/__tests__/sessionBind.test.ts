/**
 * bindMintedSession (GOO-855 PR2): the POST to bind-session with the minted session's own access
 * token and the failure policy; and the refresh that puts the app claim in the JWT, which a caller
 * owes (oweBoundSessionRefresh) and the store's bootstrap starts unawaited once its own reads have
 * settled (startOwedBoundSessionRefresh). Supabase, Sentry and the breadcrumb
 * helper are mocked; every decision runs for real.
 */
import type { Session } from '@supabase/supabase-js';
import { fakeAccessToken } from './testJwt';

const mockInvoke = jest.fn();
const mockGetSession = jest.fn();
const mockRefreshSession = jest.fn();
const mockCaptureException = jest.fn();
const mockCaptureMessage = jest.fn();
const mockBreadcrumb = jest.fn();

jest.mock('../config', () => ({
  supabase: {
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    auth: {
      getSession: () => mockGetSession(),
      refreshSession: (...a: unknown[]) => mockRefreshSession(...a),
    },
  },
}));
jest.mock('@sentry/react-native', () => ({
  captureException: (...a: unknown[]) => mockCaptureException(...a),
  captureMessage: (...a: unknown[]) => mockCaptureMessage(...a),
  addBreadcrumb: ({ category, message, data, level }: Record<string, unknown>) =>
    mockBreadcrumb(category, message, data, level),
}));

// What the client's fetch tracker says when a deadline lands (GOO-1160); answering by default.
const mockReachability = { lastBootstrapUnreachable: false, requestsSentNoResponse: false };
jest.mock('../../services/supabaseReachability', () => ({
  ...jest.requireActual('../../services/supabaseReachability'),
  supabaseReachability: {
    lastBootstrapUnreachable: () => mockReachability.lastBootstrapUnreachable,
    requestsSentNoResponse: () => mockReachability.requestsSentNoResponse,
  },
}));

import {
  BIND_RETRY_DELAYS_MS,
  BIND_TIMEOUT_MS,
  bindMintedSession,
} from '../sessionBind';
import { oweBoundSessionRefresh, startOwedBoundSessionRefresh } from '../sessionBindRefresh';
import { boundMarkerKey, createLaunchBinder } from '../../services/sessionBindLaunch';

const SID = '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f';
const OTHER_SID = '0e9d8c7b-6a5f-4e3d-8c1b-a09f8e7d6c5b';
const ID_TOKEN = 'synthetic-provider-id-token';
const REFRESH = 'synthetic-refresh-token';
const EMAIL = 'someone@example.test';

function session(sid: string | null, over: Partial<Session> = {}): Session {
  const payload: Record<string, unknown> = { sub: 'user-1', email: EMAIL };
  if (sid) payload.session_id = sid;
  return {
    access_token: fakeAccessToken(payload),
    refresh_token: REFRESH,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'user-1', email: EMAIL } as Session['user'],
    ...over,
  } as Session;
}

const MINTED = session(SID);
const EVIDENCE = { provider: 'apple' as const, idToken: ID_TOKEN };

/** A FunctionsHttpError as supabase-js returns it: name, and the Response as `context`. */
function httpError(status: number, body?: unknown): Error {
  const error = new Error(`Edge Function returned a non-2xx status code`);
  error.name = 'FunctionsHttpError';
  (error as Error & { context: unknown }).context = {
    status,
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  };
  return error;
}

function namedError(name: string): Error {
  const error = new Error('Failed to send a request to the Edge Function');
  error.name = name;
  return error;
}

/** Every backoff together: a bind whose attempts answer at once has settled after this long. */
const ALL_BACKOFF_MS = BIND_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);

/** Runs a bind under fake timers through every backoff, then reads its outcome. */
async function throughRetries<T>(pending: Promise<T>): Promise<T> {
  await jest.advanceTimersByTimeAsync(ALL_BACKOFF_MS);
  return pending;
}

/** Lets a fire-and-forget refresh run its awaits. Real timers only. */
function settleBackground(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Every argument any Sentry call or breadcrumb received, serialized, for leak checks. */
function everythingReported(): string {
  return JSON.stringify([
    mockCaptureException.mock.calls,
    mockCaptureMessage.mock.calls,
    mockBreadcrumb.mock.calls,
  ]);
}

beforeEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
  mockReachability.lastBootstrapUnreachable = false;
  mockReachability.requestsSentNoResponse = false;
  mockInvoke.mockResolvedValue({ data: { app: 'goodparts', status: 'bound' }, error: null });
  mockGetSession.mockResolvedValue({ data: { session: MINTED }, error: null });
  mockRefreshSession.mockResolvedValue({ data: { session: MINTED }, error: null });
});

afterEach(() => {
  expect(everythingReported()).not.toContain(MINTED.access_token);
  expect(everythingReported()).not.toContain(ID_TOKEN);
  expect(everythingReported()).not.toContain(REFRESH);
  expect(everythingReported()).not.toContain(EMAIL);
});

describe('the request', () => {
  it('posts the provider id_token with the minted access token, and no nonce', async () => {
    await bindMintedSession(MINTED, EVIDENCE, 'signInWithoutClaim');
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    const [name, options] = mockInvoke.mock.calls[0];
    expect(name).toBe('bind-session');
    expect(options.body).toEqual({ app: 'goodparts', provider: 'apple', id_token: ID_TOKEN });
    expect(options.headers).toEqual({ Authorization: `Bearer ${MINTED.access_token}` });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("posts an Apple sign-in's raw nonce with its id_token (GOO-1000)", async () => {
    await bindMintedSession(MINTED, { ...EVIDENCE, nonce: 'raw-nonce' }, 'linkIdentity');
    const [, options] = mockInvoke.mock.calls[0];
    expect(options.body).toEqual({ app: 'goodparts', provider: 'apple', id_token: ID_TOKEN, nonce: 'raw-nonce' });
    expect(everythingReported()).not.toContain('raw-nonce');
  });

  it('asserts the app alone for an anonymous session (no evidence)', async () => {
    await bindMintedSession(MINTED, null, 'launch');
    expect(mockInvoke.mock.calls[0][1].body).toEqual({ app: 'goodparts' });
  });

  it('skips without a request when there is no minted session', async () => {
    await expect(bindMintedSession(null, EVIDENCE, 'linkIdentity')).resolves.toBe('skipped');
    await expect(bindMintedSession(undefined, EVIDENCE, 'linkIdentity')).resolves.toBe('skipped');
    await expect(
      bindMintedSession({ ...MINTED, access_token: '' }, EVIDENCE, 'linkIdentity'),
    ).resolves.toBe('skipped');
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'bind-session skipped: no session', { site: 'linkIdentity' }, 'info');
  });
});

describe('200 and 409: done, with no refresh inside the bind', () => {
  it('a 200 settles as done without touching the live session', async () => {
    await expect(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity')).resolves.toBe('done');
    // The refresh is the caller's to owe, and the store's bootstrap starts it.
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });

  it('treats 409 as settled: done, with a warning breadcrumb and no refresh', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(409, { error: 'conflict' }) });
    await expect(bindMintedSession(MINTED, EVIDENCE, 'switchAndRedeemClaim')).resolves.toBe('done');
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'auth',
      'bind-session conflict',
      { site: 'switchAndRedeemClaim', status: 409, code: 'conflict' },
      'warning',
    );
  });
});

/** The store passes isNativeSignInActive; here, no sign-in is running. */
const NO_SIGN_IN = () => false;

/** Owes a refresh and starts it at once, as the store's bootstrap does after its reads. */
function refreshOwed(minted: Session, site: 'linkIdentity' | 'launch'): void {
  oweBoundSessionRefresh(minted, site);
  startOwedBoundSessionRefresh(NO_SIGN_IN);
}

describe('the owed refresh: recorded by the caller, started later by the store bootstrap', () => {
  it('owing starts nothing: no session read and no refresh until the bootstrap starts it', async () => {
    expect(oweBoundSessionRefresh(MINTED, 'linkIdentity')).toBeUndefined();
    await settleBackground();
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(startOwedBoundSessionRefresh(NO_SIGN_IN)).toBeUndefined();
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('starts once: a second start with nothing newly owed does nothing', async () => {
    refreshOwed(MINTED, 'linkIdentity');
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('a newer owed refresh replaces an older one that was never started', async () => {
    const newer = session(OTHER_SID);
    mockGetSession.mockResolvedValue({ data: { session: newer }, error: null });
    oweBoundSessionRefresh(MINTED, 'linkIdentity');
    oweBoundSessionRefresh(newer, 'launch');
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });
});

describe('the owed refresh waits while a native sign-in runs', () => {
  it('with nothing owed, neither asks whether a sign-in runs nor logs a deferral', async () => {
    const isSignInActive = jest.fn(() => true);
    startOwedBoundSessionRefresh(isSignInActive);
    await settleBackground();
    expect(isSignInActive).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockBreadcrumb).not.toHaveBeenCalledWith(
      'auth',
      'bind-session refresh deferred: sign-in active',
      expect.anything(),
      expect.anything(),
    );
  });

  it('defers again when a sign-in starts between the slot check and the refresh', async () => {
    // false at the slot check, true when the refresh is about to run.
    const isSignInActive = jest.fn().mockReturnValueOnce(false).mockReturnValue(true);
    oweBoundSessionRefresh(MINTED, 'launch');
    startOwedBoundSessionRefresh(isSignInActive);
    await settleBackground();
    expect(isSignInActive).toHaveBeenCalledTimes(2);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'auth',
      'bind-session refresh deferred: sign-in active',
      { site: 'launch' },
      'info',
    );
    // The owed refresh went back to the slot for that sign-in's re-bootstrap.
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('a late deferral does not clobber a newer refresh the sign-in owed meanwhile', async () => {
    const newer = session(OTHER_SID);
    let releaseRead: () => void = () => {};
    mockGetSession.mockImplementationOnce(
      () => new Promise((done) => { releaseRead = () => done({ data: { session: MINTED }, error: null }); }),
    );
    const isSignInActive = jest.fn().mockReturnValueOnce(false).mockReturnValue(true);
    oweBoundSessionRefresh(MINTED, 'launch');
    startOwedBoundSessionRefresh(isSignInActive);
    oweBoundSessionRefresh(newer, 'linkIdentity');
    releaseRead();
    await settleBackground();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    mockGetSession.mockResolvedValue({ data: { session: newer }, error: null });
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockBreadcrumb).not.toHaveBeenCalledWith(
      'auth',
      'bind-session refresh skipped: session changed',
      expect.anything(),
      expect.anything(),
    );
  });

  it('starts nothing while a sign-in is active, keeps the slot, and starts it once none runs', async () => {
    oweBoundSessionRefresh(MINTED, 'launch');
    startOwedBoundSessionRefresh(() => true);
    await settleBackground();
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'auth',
      'bind-session refresh deferred: sign-in active',
      { site: 'launch' },
      'info',
    );
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('a sign-in that owes its own refresh while one is deferred replaces it', async () => {
    const newer = session(OTHER_SID);
    mockGetSession.mockResolvedValue({ data: { session: newer }, error: null });
    oweBoundSessionRefresh(MINTED, 'launch');
    startOwedBoundSessionRefresh(() => true);
    oweBoundSessionRefresh(newer, 'linkIdentity');
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockBreadcrumb).not.toHaveBeenCalledWith(
      'auth',
      'bind-session refresh skipped: session changed',
      expect.anything(),
      'info',
    );
  });

  it('never throws: a predicate that throws reads as a sign-in running', async () => {
    oweBoundSessionRefresh(MINTED, 'launch');
    expect(() =>
      startOwedBoundSessionRefresh(() => {
        throw new Error('predicate');
      }),
    ).not.toThrow();
    await settleBackground();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    startOwedBoundSessionRefresh(NO_SIGN_IN);
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });
});

describe('the started refresh: fire-and-forget, so the next JWT carries the claim', () => {
  it('refreshes the live session when it is still the minted one', async () => {
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    // No argument: refreshing a passed-in session would save it over whatever is live.
    expect(mockRefreshSession).toHaveBeenCalledWith();
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });

  it('returns at once while the refresh never settles, and reports nothing', async () => {
    mockRefreshSession.mockImplementation(() => new Promise(() => {}));
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });

  it('matches the live session by session_id after an auto-refresh rotated its token', async () => {
    const rotated = { ...session(SID), access_token: fakeAccessToken({ sub: 'user-1', session_id: SID, iat: 2 }) };
    mockGetSession.mockResolvedValue({ data: { session: rotated }, error: null });
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('matches by access token when neither token carries a session_id', async () => {
    const bare = session(null);
    mockGetSession.mockResolvedValue({ data: { session: bare }, error: null });
    refreshOwed(bare, 'linkIdentity');
    await settleBackground();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('does not refresh once the device has moved to another session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: session(OTHER_SID) }, error: null });
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'auth',
      'bind-session refresh skipped: session changed',
      { site: 'linkIdentity' },
      'info',
    );
  });

  it('does not refresh when there is no live session or the read fails', async () => {
    mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    mockGetSession.mockResolvedValueOnce({ data: { session: MINTED }, error: new Error('read') });
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    mockGetSession.mockRejectedValueOnce(new Error('lock'));
    refreshOwed(MINTED, 'linkIdentity');
    await settleBackground();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('leaves a refresh error as a breadcrumb', async () => {
    mockRefreshSession.mockResolvedValueOnce({ data: { session: null }, error: new Error('refresh') });
    refreshOwed(MINTED, 'launch');
    await settleBackground();
    mockRefreshSession.mockRejectedValueOnce(new Error('refresh threw'));
    refreshOwed(MINTED, 'launch');
    await settleBackground();
    expect(mockBreadcrumb.mock.calls).toEqual([
      ['auth', 'bind-session refresh failed', { site: 'launch' }, 'warning'],
      ['auth', 'bind-session refresh failed', { site: 'launch' }, 'warning'],
    ]);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });
});

describe('failures never fail the caller', () => {
  it('404 (function not deployed) is a breadcrumb only', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(404) });
    await expect(bindMintedSession(MINTED, null, 'launch')).resolves.toBe('absent');
    expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'bind-session absent', { site: 'launch', status: 404 }, 'info');
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it.each([
    [401, { error: 'not_authenticated' }, 'not_authenticated'],
    [401, { error: 'session_gone' }, 'session_gone'],
    [401, { message: 'Invalid JWT' }, 'other'],
    [403, { error: 'not_anonymous' }, 'not_anonymous'],
  ])('%i %j is a breadcrumb: the session moved on', async (status, body, code) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(status, body) });
    await expect(bindMintedSession(MINTED, null, 'launch')).resolves.toBe('skipped');
    expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'bind-session skipped', { site: 'launch', status, code }, 'info');
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it.each([
    'identity_mismatch',
    'replayed',
    'session_older_than_token',
    'token_invalid',
    'token_expired',
    'token_too_old',
    'token_wrong_issuer',
    'token_wrong_audience',
    'token_wrong_azp',
    'nonce_mismatch',
    'nonce_missing',
    'nonce_required',
    'app_mismatch',
  ])('403 %s is a warning tagged with the code only', async (code) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(403, { error: code }) });
    await expect(bindMintedSession(MINTED, EVIDENCE, 'signInWithoutClaim')).resolves.toBe('refused');
    expect(mockCaptureMessage).toHaveBeenCalledWith('bind-session refused', {
      level: 'warning',
      tags: { flow: 'bindSession', site: 'signInWithoutClaim', provider: 'apple', status: '403', code },
    });
  });

  it('an unknown 403 code is reported as other, never echoed', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(403, { error: `leak ${ID_TOKEN}` }) });
    await bindMintedSession(MINTED, EVIDENCE, 'signInWithoutClaim');
    expect(mockCaptureMessage.mock.calls[0][1].tags.code).toBe('other');
  });

  it.each([
    [400, { error: 'invalid_body' }, 'invalid_body'],
    [405, { error: 'method_not_allowed' }, 'method_not_allowed'],
  ])('%i is a contract bug, reported at error level', async (status, body, code) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(status, body) });
    await expect(bindMintedSession(MINTED, null, 'launch')).resolves.toBe('refused');
    expect(mockCaptureMessage).toHaveBeenCalledWith('bind-session refused', {
      level: 'error',
      tags: { flow: 'bindSession', site: 'launch', provider: 'none', status: String(status), code },
    });
  });

  it('another 4xx (a gateway 429) is a warning with an unreadable body', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(429) });
    await expect(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity')).resolves.toBe('refused');
    expect(mockCaptureMessage.mock.calls[0][1]).toEqual({
      level: 'warning',
      tags: { flow: 'bindSession', site: 'linkIdentity', provider: 'apple', status: '429', code: 'unreadable' },
    });
  });

  it.each([
    [500, { error: 'internal' }, 'internal'],
    [500, { error: 'server_misconfigured' }, 'server_misconfigured'],
    [503, { error: 'provider_keys_unavailable' }, 'provider_keys_unavailable'],
    [503, { error: 'auth_unavailable' }, 'auth_unavailable'],
    [503, 'not an object', 'other'],
    [502, null, 'other'],
  ])('%i %j, every attempt, is one exception carrying the last code and no token', async (status, body, code) => {
    jest.useFakeTimers();
    mockInvoke.mockResolvedValue({ data: null, error: httpError(status, body) });
    await expect(throughRetries(bindMintedSession(MINTED, EVIDENCE, 'failedSwitch'))).resolves.toBe('failed');
    expect(mockInvoke).toHaveBeenCalledTimes(3);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    const [error, context] = mockCaptureException.mock.calls[0];
    expect(error).toEqual(new Error('bind-session failed'));
    expect(context).toEqual({
      tags: { flow: 'bindSession', site: 'failedSwitch', provider: 'apple', status: String(status), code },
    });
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it.each([
    ['FunctionsFetchError', 'FunctionsFetchError'],
    ['FunctionsRelayError', 'FunctionsRelayError'],
    ['TypeError', 'other'],
  ])('a %s, every attempt, is one exception tagged %s', async (name, failure) => {
    jest.useFakeTimers();
    mockInvoke.mockResolvedValue({ data: null, error: namedError(name) });
    await expect(throughRetries(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity'))).resolves.toBe('failed');
    expect(mockInvoke).toHaveBeenCalledTimes(3);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureException).toHaveBeenCalledWith(new Error('bind-session failed'), {
      tags: { flow: 'bindSession', site: 'linkIdentity', provider: 'apple', failure },
    });
  });

  it('a thrown invoke, or a non-Error, is an exception tagged other', async () => {
    jest.useFakeTimers();
    mockInvoke.mockRejectedValue(new Error(`boom ${MINTED.access_token}`));
    await expect(throughRetries(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity'))).resolves.toBe('failed');
    mockInvoke.mockResolvedValue({ data: null, error: 'string error' });
    await expect(throughRetries(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity'))).resolves.toBe('failed');
    expect(mockCaptureException.mock.calls.map((c) => c[1].tags.failure)).toEqual(['other', 'other']);
  });

  it('an FunctionsHttpError without a numeric status is a transport failure', async () => {
    jest.useFakeTimers();
    const odd = namedError('FunctionsHttpError');
    (odd as Error & { context: unknown }).context = { status: 'nope' };
    mockInvoke.mockResolvedValue({ data: null, error: odd });
    await expect(throughRetries(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity'))).resolves.toBe('failed');
    const noContext = namedError('FunctionsHttpError');
    mockInvoke.mockResolvedValue({ data: null, error: noContext });
    await expect(throughRetries(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity'))).resolves.toBe('failed');
    expect(mockCaptureException.mock.calls.map((c) => c[1].tags.failure)).toEqual(['other', 'other']);
  });

  it('settles by the deadline when the request never answers, and aborts it', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    mockInvoke.mockImplementation((_name: string, options: { signal: AbortSignal }) => {
      signal = options.signal;
      return new Promise(() => {});
    });
    const result = bindMintedSession(MINTED, EVIDENCE, 'switchAndRedeemClaim', 5_000);
    await jest.advanceTimersByTimeAsync(4_999);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('failed');
    expect(signal?.aborted).toBe(true);
    expect(mockCaptureException).toHaveBeenCalledWith(new Error('bind-session failed'), {
      tags: { flow: 'bindSession', site: 'switchAndRedeemClaim', provider: 'apple', failure: 'timeout' },
    });
  });

  it('files a deadline with requests sent and nothing back under the bootstrap\'s shared fingerprint', async () => {
    jest.useFakeTimers();
    mockReachability.requestsSentNoResponse = true;
    mockInvoke.mockImplementation(() => new Promise(() => {}));
    const result = bindMintedSession(MINTED, null, 'launch', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    expect(mockCaptureException).toHaveBeenCalledWith(new Error('bind-session failed'), {
      tags: {
        flow: 'bindSession',
        site: 'launch',
        provider: 'none',
        failure: 'timeout',
        network_reachability: 'requests_sent_no_response',
      },
      fingerprint: ['supabase-unreachable', 'requests_sent_no_response'],
    });
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });

  it('leaves a breadcrumb, not a second issue, when the bootstrap already timed out the same way', async () => {
    jest.useFakeTimers();
    mockReachability.lastBootstrapUnreachable = true;
    mockReachability.requestsSentNoResponse = true;
    mockInvoke.mockImplementation(() => new Promise(() => {}));
    const result = bindMintedSession(MINTED, null, 'launch', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'auth',
      'bind-session timed out: Supabase is not answering',
      { site: 'launch', failure: 'timeout' },
      'warning',
    );
  });

  it('reports as before when an old bootstrap went unanswered but the network answers now', async () => {
    jest.useFakeTimers();
    mockReachability.lastBootstrapUnreachable = true;
    mockReachability.requestsSentNoResponse = false;
    mockInvoke.mockImplementation(() => new Promise(() => {}));
    const result = bindMintedSession(MINTED, EVIDENCE, 'switchAndRedeemClaim', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    expect(mockCaptureException).toHaveBeenCalledWith(new Error('bind-session failed'), {
      tags: { flow: 'bindSession', site: 'switchAndRedeemClaim', provider: 'apple', failure: 'timeout' },
    });
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });

  it('reports a timeout once: the aborted request settling late adds no second report', async () => {
    jest.useFakeTimers();
    // As functions-js does: the aborted fetch comes back as {error: FunctionsFetchError}.
    mockInvoke.mockImplementation(
      (_name: string, options: { signal: AbortSignal }) =>
        new Promise((resolve) => {
          options.signal.addEventListener('abort', () =>
            resolve({ data: null, error: namedError('FunctionsFetchError') }),
          );
        }),
    );
    const result = bindMintedSession(MINTED, EVIDENCE, 'switchAndRedeemClaim', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    await jest.advanceTimersByTimeAsync(1_000);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureException.mock.calls[0][1].tags.failure).toBe('timeout');
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });

  it('a late 5xx after the deadline adds no second exception', async () => {
    jest.useFakeTimers();
    let answer: (value: unknown) => void = () => {};
    mockInvoke.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const result = bindMintedSession(MINTED, EVIDENCE, 'linkIdentity', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    answer({ data: null, error: httpError(503, { error: 'internal' }) });
    await jest.advanceTimersByTimeAsync(0);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });

  it('a late 200 after the deadline neither refreshes nor reports', async () => {
    jest.useFakeTimers();
    let answer: (value: unknown) => void = () => {};
    mockInvoke.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const result = bindMintedSession(MINTED, EVIDENCE, 'linkIdentity', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    answer({ data: { status: 'bound' }, error: null });
    await jest.advanceTimersByTimeAsync(0);
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });

  it('a late 4xx after the deadline adds no message or breadcrumb', async () => {
    jest.useFakeTimers();
    let answer: (value: unknown) => void = () => {};
    mockInvoke.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const result = bindMintedSession(MINTED, EVIDENCE, 'linkIdentity', 5_000);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe('failed');
    answer({ data: null, error: httpError(404) });
    await jest.advanceTimersByTimeAsync(0);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    expect(mockBreadcrumb).not.toHaveBeenCalled();
  });
});

describe('retries: an outage, not a refusal, is tried again inside the deadline', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  it('503 provider_keys_unavailable, then 200: binds and reports nothing', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: httpError(503, { error: 'provider_keys_unavailable' }) });
    const result = bindMintedSession(MINTED, EVIDENCE, 'signInWithoutClaim');
    await jest.advanceTimersByTimeAsync(BIND_RETRY_DELAYS_MS[0] - 1);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('done');
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    // The retry is the same request: the minted token and the same evidence.
    expect(mockInvoke.mock.calls[1][1].body).toEqual(mockInvoke.mock.calls[0][1].body);
    expect(mockInvoke.mock.calls[1][1].headers).toEqual({ Authorization: `Bearer ${MINTED.access_token}` });
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'auth',
      'bind-session retry',
      { site: 'signInWithoutClaim', attempt: 1, status: 503, code: 'provider_keys_unavailable' },
      'warning',
    );
  });

  /** The launch binder's own retries are sessionBindLaunchRetry.test.ts's; none fires here. */
  const NO_LAUNCH_RETRY = { isForeground: () => true, setTimer: () => () => {}, onForeground: () => {}, startOwedRefresh: () => {}, gaveUp: () => {} };

  it('a launch bind that recovers from a 503 auth_unavailable stores the bound marker', async () => {
    const anon = { ...session(SID), access_token: fakeAccessToken({ sub: 'anon-1', session_id: SID, is_anonymous: true }) };
    mockGetSession.mockResolvedValue({ data: { session: anon }, error: null });
    mockInvoke.mockResolvedValueOnce({ data: null, error: httpError(503, { error: 'auth_unavailable' }) });
    const markers = new Set<string>();
    const ensure = createLaunchBinder({
      getSession: async () => anon,
      isSignInActive: () => false,
      readMarker: async (key) => markers.has(key),
      writeMarker: async (key) => {
        markers.add(key);
      },
      bind: (live) => bindMintedSession(live, null, 'launch'),
      breadcrumb: jest.fn(),
      ...NO_LAUNCH_RETRY,
    });
    await expect(throughRetries(ensure())).resolves.toBe('done');
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(markers.has(boundMarkerKey(SID))).toBe(true);
  });

  it('a launch bind whose 503s run out stores no marker', async () => {
    const anon = { ...session(SID), access_token: fakeAccessToken({ sub: 'anon-1', session_id: SID, is_anonymous: true }) };
    mockInvoke.mockResolvedValue({ data: null, error: httpError(503, { error: 'auth_unavailable' }) });
    const markers = new Set<string>();
    const ensure = createLaunchBinder({
      getSession: async () => anon,
      isSignInActive: () => false,
      readMarker: async (key) => markers.has(key),
      writeMarker: async (key) => {
        markers.add(key);
      },
      bind: (live) => bindMintedSession(live, null, 'launch'),
      breadcrumb: jest.fn(),
      ...NO_LAUNCH_RETRY,
    });
    await expect(throughRetries(ensure())).resolves.toBe('failed');
    expect(markers.size).toBe(0);
  });

  it('503 on every attempt: three requests, one exception tagged with the last code, never a throw', async () => {
    mockInvoke
      .mockResolvedValueOnce({ data: null, error: httpError(503, { error: 'provider_keys_unavailable' }) })
      .mockResolvedValueOnce({ data: null, error: namedError('FunctionsFetchError') })
      .mockResolvedValueOnce({ data: null, error: httpError(503, { error: 'auth_unavailable' }) });
    const result = bindMintedSession(MINTED, EVIDENCE, 'signInWithoutClaim');
    await jest.advanceTimersByTimeAsync(BIND_RETRY_DELAYS_MS[0]);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockCaptureException).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(BIND_RETRY_DELAYS_MS[1]);
    await expect(result).resolves.toBe('failed');
    expect(mockInvoke).toHaveBeenCalledTimes(3);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureException).toHaveBeenCalledWith(new Error('bind-session failed'), {
      tags: { flow: 'bindSession', site: 'signInWithoutClaim', provider: 'apple', status: '503', code: 'auth_unavailable' },
    });
    expect(mockBreadcrumb.mock.calls.filter((c) => c[1] === 'bind-session retry').map((c) => c[2])).toEqual([
      { site: 'signInWithoutClaim', attempt: 1, status: 503, code: 'provider_keys_unavailable' },
      { site: 'signInWithoutClaim', attempt: 2, failure: 'FunctionsFetchError' },
    ]);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(BIND_TIMEOUT_MS);
    expect(mockInvoke).toHaveBeenCalledTimes(3);
  });

  it('a network error is retried', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: namedError('FunctionsFetchError') });
    await expect(throughRetries(bindMintedSession(MINTED, null, 'launch'))).resolves.toBe('done');
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it.each([
    [401, { error: 'not_authenticated' }],
    [401, { error: 'session_gone' }],
    [403, { error: 'not_anonymous' }],
    [403, { error: 'replayed' }],
    [403, { error: 'token_too_old' }],
    [404, undefined],
    [400, { error: 'invalid_body' }],
    [429, undefined],
  ])('%i %j is final: never retried', async (status, body) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(status, body) });
    await throughRetries(bindMintedSession(MINTED, EVIDENCE, 'linkIdentity'));
    await jest.advanceTimersByTimeAsync(BIND_TIMEOUT_MS);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockBreadcrumb.mock.calls.map((c) => c[1])).not.toContain('bind-session retry');
  });

  it('a deadline during a backoff reports one timeout and makes no further request', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(503, { error: 'auth_unavailable' }) });
    // The second backoff would end past this deadline: the deadline wins.
    const deadline = BIND_RETRY_DELAYS_MS[0] + 500;
    const result = bindMintedSession(MINTED, EVIDENCE, 'switchAndRedeemClaim', deadline);
    await jest.advanceTimersByTimeAsync(deadline);
    await expect(result).resolves.toBe('failed');
    // The deadline woke the pending backoff at once: no wait timer outlives it.
    expect(jest.getTimerCount()).toBe(0);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(BIND_TIMEOUT_MS);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    // The outage the deadline cut short stays on the one capture: it is not a plain timeout.
    expect(mockCaptureException.mock.calls[0][1].tags).toEqual(
      expect.objectContaining({ failure: 'timeout', status: '503', code: 'auth_unavailable' }),
    );
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    // Both retries were scheduled before the deadline; nothing is reported after it.
    expect(mockBreadcrumb.mock.calls.map((c) => c[2].attempt)).toEqual([1, 2]);
  });

  it('a deadline during a retried request stays quiet when that request settles late', async () => {
    let answerRetry: (value: unknown) => void = () => {};
    mockInvoke
      .mockResolvedValueOnce({ data: null, error: namedError('FunctionsFetchError') })
      .mockImplementationOnce(() => new Promise((resolve) => { answerRetry = resolve; }));
    const deadline = BIND_RETRY_DELAYS_MS[0] + 500;
    const result = bindMintedSession(MINTED, EVIDENCE, 'linkIdentity', deadline);
    await jest.advanceTimersByTimeAsync(deadline);
    await expect(result).resolves.toBe('failed');
    answerRetry({ data: null, error: httpError(503, { error: 'auth_unavailable' }) });
    await jest.advanceTimersByTimeAsync(BIND_TIMEOUT_MS);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    // Tagged with the transport failure seen before the retry, not the late answer after it.
    const { tags } = mockCaptureException.mock.calls[0][1];
    expect(tags).toEqual(expect.objectContaining({ failure: 'timeout', last_failure: 'FunctionsFetchError' }));
    expect(tags).not.toHaveProperty('status');
    expect(mockBreadcrumb.mock.calls.map((c) => c[1])).toEqual(['bind-session retry']);
  });

  it('the backoffs fit well inside the sign-in step bound and the token age', () => {
    expect(BIND_RETRY_DELAYS_MS).toHaveLength(2);
    expect(ALL_BACKOFF_MS).toBeLessThan(BIND_TIMEOUT_MS / 2);
  });
});
