/**
 * Settings' two Supabase Auth calls for the ChatGPT connection (GOO-901), over a fake `auth.oauth`.
 * Measured against a scratch stack: listGrants answers 200 with the grant rows; a revoke answers
 * 204, and 404 `oauth_consent_not_found` once nothing is left to revoke.
 */
const mockListGrants = jest.fn();
const mockRevokeGrant = jest.fn();
const mockRequireSession = jest.fn(async () => 'u1');

jest.mock('../config', () => ({
  supabase: { auth: { oauth: { listGrants: () => mockListGrants(), revokeGrant: (o: unknown) => mockRevokeGrant(o) } } },
  requireSupabaseSession: () => mockRequireSession(),
}));

import { grantFailureOf, listOAuthGrants, revokeOAuthGrant, sessionUid } from '../oauthGrants';

const authError = (code: string, status: number) => Object.assign(new Error(code), { name: 'AuthApiError', code, status });

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireSession.mockResolvedValue('u1');
});

describe('listOAuthGrants', () => {
  it('reads the session’s grants', async () => {
    mockListGrants.mockResolvedValue({
      data: [{ client: { id: 'c1', name: 'ChatGPT' }, scopes: ['openid'], granted_at: '2026-10-01T10:00:00Z' }],
      error: null,
    });
    await expect(listOAuthGrants()).resolves.toEqual([{ clientId: 'c1', clientName: 'ChatGPT', grantedAt: '2026-10-01T10:00:00Z' }]);
    expect(mockRequireSession).toHaveBeenCalled();
  });

  it('reads an OAuth server that is off as nothing connected', async () => {
    mockListGrants.mockResolvedValue({ data: null, error: authError('feature_disabled', 404) });
    await expect(listOAuthGrants()).resolves.toEqual([]);
  });

  it('throws any other failure, classified', async () => {
    mockListGrants.mockResolvedValue({ data: null, error: authError('unexpected_failure', 500) });
    const error = await listOAuthGrants().catch((e: unknown) => e);
    expect(grantFailureOf(error)).toBe('transient');
    expect((error as Error).message).toBe('unexpected_failure');
  });

  it('never creates a session to ask', async () => {
    mockRequireSession.mockRejectedValue(new Error('No Supabase session'));
    await expect(listOAuthGrants()).rejects.toThrow('No Supabase session');
    expect(mockListGrants).not.toHaveBeenCalled();
  });
});

describe('revokeOAuthGrant', () => {
  it('revokes the client named', async () => {
    mockRevokeGrant.mockResolvedValue({ data: {}, error: null });
    await expect(revokeOAuthGrant('c1')).resolves.toBe('revoked');
    expect(mockRevokeGrant).toHaveBeenCalledWith({ clientId: 'c1' });
  });

  it('reads a grant already gone as done: idempotent', async () => {
    mockRevokeGrant.mockResolvedValue({ data: null, error: authError('oauth_consent_not_found', 404) });
    await expect(revokeOAuthGrant('c1')).resolves.toBe('no_grant');
    mockRevokeGrant.mockResolvedValue({ data: null, error: authError('feature_disabled', 404) });
    await expect(revokeOAuthGrant('c1')).resolves.toBe('no_grant');
  });

  it('throws a session or network failure, classified', async () => {
    mockRevokeGrant.mockResolvedValue({ data: null, error: authError('session_not_found', 403) });
    expect(grantFailureOf(await revokeOAuthGrant('c1').catch((e: unknown) => e))).toBe('session');
  });
});

describe('sessionUid', () => {
  it('is the current session’s uid', async () => {
    await expect(sessionUid()).resolves.toBe('u1');
  });
});

describe('grantFailureOf', () => {
  it('reads anything unclassified as transient', () => {
    expect(grantFailureOf(new Error('x'))).toBe('transient');
    expect(grantFailureOf(null)).toBe('transient');
    expect(grantFailureOf({ grantFailure: 'bogus' })).toBe('transient');
  });
});
