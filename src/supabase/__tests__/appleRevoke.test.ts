/**
 * Revoking Sign in with Apple before an account is deleted (GOO-837). The native sheet and the
 * edge-function call are mocked; the failure mapping runs for real.
 */
const mockAppleSignIn = jest.fn();
const mockInvoke = jest.fn();
const mockCaptureMessage = jest.fn();
const mockCaptureException = jest.fn();
const mockAddBreadcrumb = jest.fn();

jest.mock('expo-apple-authentication', () => ({
  signInAsync: (...args: unknown[]) => mockAppleSignIn(...args),
}));
jest.mock('../config', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => mockInvoke(...args) } },
}));
jest.mock('@sentry/react-native', () => ({
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  addBreadcrumb: (...args: unknown[]) => mockAddBreadcrumb(...args),
}));
// The real module also loads the Google native module; only its cancel class matters here.
jest.mock('../nativeIdentityTokens', () => ({
  AuthCancelledError: class AuthCancelledError extends Error {},
}));

import {
  APPLE_REVOKE_FUNCTION,
  AppleRevokeError,
  GOODPARTS_APPLE_CLIENT_ID,
  appleAuthorizationCode,
  revokeAppleSignIn,
} from '../appleRevoke';
import { AuthCancelledError } from '../nativeIdentityTokens';

const CODE = 'synthetic-authorization-code';

/** The shape supabase-js gives a non-2xx answer: a FunctionsHttpError whose context is the Response. */
function httpError(status: number, body: unknown): Error {
  const error = new Error('Edge Function returned a non-2xx status code') as Error & { context: unknown };
  error.name = 'FunctionsHttpError';
  error.context = {
    status,
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body)),
  };
  return error;
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );
}

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;
let consoleSpies: jest.SpyInstance[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  // On device Sentry's console integration turns console calls into breadcrumbs, so a logged code
  // would ride along on the next event. Capture every console channel to hold the "never log" rule.
  consoleSpies = CONSOLE_METHODS.map((method) => jest.spyOn(console, method).mockImplementation(() => {}));
  mockAppleSignIn.mockResolvedValue({ authorizationCode: CODE, identityToken: 'unused' });
  mockInvoke.mockResolvedValue({ data: null, error: null });
});

afterEach(() => {
  for (const spy of consoleSpies) spy.mockRestore();
});

describe('appleAuthorizationCode', () => {
  it('asks the Apple sheet for a code with no scopes', async () => {
    await expect(appleAuthorizationCode()).resolves.toBe(CODE);
    expect(mockAppleSignIn).toHaveBeenCalledWith({ requestedScopes: [] });
  });

  it('turns a cancelled sheet into AuthCancelledError', async () => {
    mockAppleSignIn.mockRejectedValue(Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }));
    await expect(appleAuthorizationCode()).rejects.toBeInstanceOf(AuthCancelledError);
  });

  it('passes any other sheet failure through', async () => {
    const failure = Object.assign(new Error('failed'), { code: 'ERR_REQUEST_FAILED' });
    mockAppleSignIn.mockRejectedValue(failure);
    await expect(appleAuthorizationCode()).rejects.toBe(failure);
  });

  it('passes a non-object rejection through', async () => {
    mockAppleSignIn.mockRejectedValue('boom');
    await expect(appleAuthorizationCode()).rejects.toBe('boom');
  });

  it('fails when Apple returns no authorization code', async () => {
    mockAppleSignIn.mockResolvedValue({ authorizationCode: null });
    await expect(appleAuthorizationCode()).rejects.toThrow(/no authorization code/i);
  });
});

describe('revokeAppleSignIn', () => {
  it('sends the GoodParts client id and the fresh code to apple-revoke', async () => {
    await expect(revokeAppleSignIn()).resolves.toBeUndefined();
    expect(APPLE_REVOKE_FUNCTION).toBe('apple-revoke');
    expect(GOODPARTS_APPLE_CLIENT_ID).toBe('com.feelingmindful.goodparts');
    expect(mockInvoke).toHaveBeenCalledWith('apple-revoke', {
      body: { client_id: 'com.feelingmindful.goodparts', authorization_code: CODE },
    });
  });

  it('rethrows a cancelled sheet unchanged and calls nothing', async () => {
    mockAppleSignIn.mockRejectedValue({ code: 'ERR_REQUEST_CANCELED' });
    await expect(revokeAppleSignIn()).rejects.toBeInstanceOf(AuthCancelledError);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('reports a failed Apple sheet as unavailable and calls nothing', async () => {
    mockAppleSignIn.mockRejectedValue(new Error('sheet failed'));
    const error = await failureOf(revokeAppleSignIn());
    expect(error).toBeInstanceOf(AppleRevokeError);
    expect(error).toMatchObject({ reason: 'unavailable', name: 'AppleRevokeError' });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('reports a different Apple ID as a mismatch', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(403, { error: 'apple_account_mismatch' }) });
    await expect(failureOf(revokeAppleSignIn())).resolves.toMatchObject({ reason: 'mismatch' });
  });

  it.each([
    ['another 403', httpError(403, { error: 'app_mismatch' })],
    ['a 502 from Apple', httpError(502, { error: 'apple_revoke_failed' })],
    ['a 503 with no secrets', httpError(503, { error: 'apple_revoke_not_configured' })],
    ['a mismatch code on the wrong status', httpError(400, { error: 'apple_account_mismatch' })],
    ['an unreadable body', httpError(403, new Error('not json'))],
    ['a non-object body', httpError(403, 'apple_account_mismatch')],
    ['a null body', httpError(403, null)],
    ['a relay error', Object.assign(new Error('relay'), { name: 'FunctionsRelayError' })],
    ['a fetch error', Object.assign(new Error('fetch'), { name: 'FunctionsFetchError' })],
  ])('reports %s as unavailable', async (_label, error) => {
    mockInvoke.mockResolvedValue({ data: null, error });
    await expect(failureOf(revokeAppleSignIn())).resolves.toMatchObject({ reason: 'unavailable' });
  });

  it('reports a thrown invoke as unavailable', async () => {
    mockInvoke.mockRejectedValue('network down');
    await expect(failureOf(revokeAppleSignIn())).resolves.toMatchObject({ reason: 'unavailable' });
  });

  it('reports a FunctionsHttpError without a status as unavailable', async () => {
    const error = Object.assign(new Error('odd'), { name: 'FunctionsHttpError', context: {} });
    mockInvoke.mockResolvedValue({ data: null, error });
    await expect(failureOf(revokeAppleSignIn())).resolves.toMatchObject({ reason: 'unavailable' });
  });

  it('records the failure in Sentry without the authorization code', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError(502, { error: 'apple_exchange_failed' }) });
    await failureOf(revokeAppleSignIn());
    expect(mockCaptureMessage).toHaveBeenCalledWith('apple_revoke_failed', {
      level: 'warning',
      tags: { reason: 'unavailable', status: '502' },
    });
    expect(JSON.stringify(mockCaptureMessage.mock.calls)).not.toContain(CODE);
  });

  it('records a transport failure with no status', async () => {
    mockInvoke.mockRejectedValue(new Error('offline'));
    await failureOf(revokeAppleSignIn());
    expect(mockCaptureMessage).toHaveBeenCalledWith('apple_revoke_failed', {
      level: 'warning',
      tags: { reason: 'unavailable', status: 'none' },
    });
  });

  it('never logs the authorization code or sends it to Sentry on any path', async () => {
    const paths: Array<() => void> = [
      () => undefined,
      () => mockInvoke.mockResolvedValue({ data: null, error: httpError(403, { error: 'apple_account_mismatch' }) }),
      () => mockInvoke.mockResolvedValue({ data: null, error: httpError(502, { error: 'apple_revoke_failed' }) }),
      () => mockInvoke.mockRejectedValue(new Error('offline')),
      () => mockAppleSignIn.mockResolvedValue({ authorizationCode: null }),
    ];
    for (const arrange of paths) {
      mockAppleSignIn.mockResolvedValue({ authorizationCode: CODE, identityToken: 'unused' });
      mockInvoke.mockResolvedValue({ data: null, error: null });
      arrange();
      await revokeAppleSignIn().catch(() => undefined);
    }
    expect(mockInvoke).toHaveBeenCalledTimes(4);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(4);
    const observed = [
      ...consoleSpies.map((spy) => spy.mock.calls),
      mockCaptureMessage.mock.calls,
      mockCaptureException.mock.calls,
      mockAddBreadcrumb.mock.calls,
    ];
    expect(JSON.stringify(observed)).not.toContain(CODE);
  });
});
