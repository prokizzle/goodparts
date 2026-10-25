/**
 * The app's only door to the journal (GOO-1034): reachable only with a URL and the call's switch,
 * refused as the vault's own 503 otherwise (PR4), the session's own JWT and expected-caller header
 * on every call, errors in the app's PostgREST shape.
 */
const mockGetSession = jest.fn();
const mockRequireSession = jest.fn();
jest.mock('../../supabase/config', () => ({
  get supabase() {
    return { auth: { getSession: mockGetSession } };
  },
  requireSupabaseSession: () => mockRequireSession(),
}));
const mockIsFeatureOn = jest.fn();
jest.mock('../../services/killSwitches', () => ({ isFeatureOn: (key: string) => mockIsFeatureOn(key) }));

import {
  createdCursorBefore,
  isVaultNotFound,
  isVaultUnavailable,
  vaultAvailable,
  vaultBaseUrl,
  vaultGet,
  vaultList,
  vaultPost,
} from '../vaultClient';

const ORIGINAL_URL = process.env.EXPO_PUBLIC_VAULT_URL;
const fetchMock = jest.fn();

beforeEach(() => {
  process.env.EXPO_PUBLIC_VAULT_URL = 'https://worker.example.test/vault/v1/';
  mockRequireSession.mockResolvedValue('user-1');
  mockGetSession.mockResolvedValue({ data: { session: { access_token: 'jwt-1' } } });
  mockIsFeatureOn.mockReturnValue(true);
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  if (ORIGINAL_URL === undefined) delete process.env.EXPO_PUBLIC_VAULT_URL;
  else process.env.EXPO_PUBLIC_VAULT_URL = ORIGINAL_URL;
});

function answer(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}
function unreadable(status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new Error('not json');
    },
  } as unknown as Response;
}

describe('vaultBaseUrl and vaultAvailable', () => {
  it('trims the URL and drops trailing slashes', () => {
    expect(vaultBaseUrl()).toBe('https://worker.example.test/vault/v1');
    process.env.EXPO_PUBLIC_VAULT_URL = '  https://a.test/vault/v1  ';
    expect(vaultBaseUrl()).toBe('https://a.test/vault/v1');
  });

  it('is unavailable without a URL, whatever the switch says', () => {
    delete process.env.EXPO_PUBLIC_VAULT_URL;
    expect(vaultBaseUrl()).toBeNull();
    expect(vaultAvailable('vault_reads')).toBe(false);
    process.env.EXPO_PUBLIC_VAULT_URL = '   ';
    expect(vaultAvailable('vault_writes')).toBe(false);
  });

  it('asks the switch it is given, and only that one', () => {
    mockIsFeatureOn.mockImplementation((key: string) => key === 'vault_writes');
    expect(vaultAvailable('vault_writes')).toBe(true);
    expect(vaultAvailable('vault_reads')).toBe(false);
    expect(mockIsFeatureOn).toHaveBeenCalledWith('vault_reads');
  });
});

describe('a vault that is switched off or has no URL', () => {
  it('refuses a read before anything leaves the phone, as the vault\'s own 503', async () => {
    mockIsFeatureOn.mockImplementation((key: string) => key !== 'vault_reads');
    const error = await vaultGet('/entries').catch((e: unknown) => e);
    expect(isVaultUnavailable(error)).toBe(true);
    expect((error as Error).message).toBe('vault_unavailable [code=503 details=vault_reads]');
    expect(mockRequireSession).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('holds a write to vault_writes, and a read POST to the switch it names', async () => {
    mockIsFeatureOn.mockImplementation((key: string) => key !== 'vault_writes');
    const write = await vaultPost('/entries', {}).catch((e: unknown) => e);
    expect((write as Error).message).toBe('vault_unavailable [code=503 details=vault_writes]');
    fetchMock.mockResolvedValue(answer(200, { ok: true }));
    await expect(vaultPost('/export', {}, 'user-1', 'vault_reads')).resolves.toEqual({ ok: true });
    mockIsFeatureOn.mockReturnValue(false);
    const read = await vaultPost('/export', {}, 'user-1', 'vault_reads').catch((e: unknown) => e);
    expect((read as Error).message).toBe('vault_unavailable [code=503 details=vault_reads]');
  });

  it('refuses without a URL', async () => {
    delete process.env.EXPO_PUBLIC_VAULT_URL;
    expect(isVaultUnavailable(await vaultGet('/parts').catch((e: unknown) => e))).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is told apart from every other error', () => {
    expect(isVaultUnavailable(new Error('not_found [code=404]'))).toBe(false);
    expect(isVaultUnavailable(new Error('vault_unavailable'))).toBe(false);
    expect(isVaultUnavailable('vault_unavailable [code=503]')).toBe(false);
  });
});

describe('vaultGet', () => {
  it('sends the session JWT and the expected-caller header, with the query parameters given', async () => {
    fetchMock.mockResolvedValue(answer(200, { items: [] }));
    await expect(vaultGet('/entries', { limit: 20, cursor: null, kind: undefined, part_id: 'p1' })).resolves.toEqual({ items: [] });
    expect(fetchMock).toHaveBeenCalledWith('https://worker.example.test/vault/v1/entries?limit=20&part_id=p1', {
      method: 'GET',
      headers: { authorization: 'Bearer jwt-1', 'x-goodparts-expected-uid': 'user-1' },
    });
  });

  it('sends no query string without parameters', async () => {
    fetchMock.mockResolvedValue(answer(200, { part: null }));
    await vaultGet('/parts/p1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://worker.example.test/vault/v1/parts/p1');
  });

  it('rethrows a refusal in the PostgREST error shape, detail included', async () => {
    fetchMock.mockResolvedValue(answer(409, { error: 'session_mismatch' }));
    await expect(vaultGet('/entries')).rejects.toThrow('session_mismatch [code=409]');
    fetchMock.mockResolvedValue(answer(422, { error: 'invalid_import_entry', detail: 'entry 2' }));
    await expect(vaultGet('/entries')).rejects.toThrow('invalid_import_entry [code=422 details=entry 2]');
  });

  it('names the status when the error body is not one it can read', async () => {
    fetchMock.mockResolvedValue(unreadable(503));
    await expect(vaultGet('/entries')).rejects.toThrow('vault_http_503 [code=503]');
    fetchMock.mockResolvedValue(answer(500, 'nope'));
    await expect(vaultGet('/entries')).rejects.toThrow('vault_http_500 [code=500]');
  });

  it('reads a 2xx with no JSON body as null', async () => {
    fetchMock.mockResolvedValue(unreadable(200));
    await expect(vaultGet('/parts/p1')).resolves.toBeNull();
  });

  it('refuses without a session, a token or a URL, and never calls the network', async () => {
    mockRequireSession.mockRejectedValueOnce(new Error('no session'));
    await expect(vaultGet('/entries')).rejects.toThrow('no session');
    mockGetSession.mockResolvedValueOnce({ data: { session: null } });
    await expect(vaultGet('/entries')).rejects.toThrow('vault: no session token');
    delete process.env.EXPO_PUBLIC_VAULT_URL;
    await expect(vaultGet('/entries')).rejects.toThrow('vault_unavailable [code=503');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets a network failure through as it came', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(vaultGet('/entries')).rejects.toThrow('Network request failed');
  });
});

describe('vaultList', () => {
  const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: `r${from + i}` }));
  const urls = () => fetchMock.mock.calls.map((call) => String(call[0]).replace('https://worker.example.test/vault/v1', ''));

  it('follows next_cursor until it holds the rows asked for: a refresh of 200 scrolled entries plus the probe row', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, { items: rows(0, 100), next_cursor: 'c1' }))
      .mockResolvedValueOnce(answer(200, { items: rows(100, 100), next_cursor: 'c2' }))
      .mockResolvedValueOnce(answer(200, { items: rows(200, 1), next_cursor: 'c3' }));
    const items = await vaultList<{ id: string }>('/entries', 201);
    expect(items).toHaveLength(201);
    expect(items[0]?.id).toBe('r0');
    expect(items[200]?.id).toBe('r200');
    // Each call asks for what is still missing, clamped to the page, from where the last page ended.
    expect(urls()).toEqual(['/entries?limit=100', '/entries?limit=100&cursor=c1', '/entries?limit=1&cursor=c2']);
  });

  it('stops where the vault runs out, with fewer rows than asked', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, { items: rows(0, 100), next_cursor: 'c1' }))
      .mockResolvedValueOnce(answer(200, { items: rows(100, 20), next_cursor: null }));
    await expect(vaultList('/parts', 500)).resolves.toHaveLength(120);
    expect(urls()).toEqual(['/parts?limit=100', '/parts?limit=100&cursor=c1']);
  });

  it('is one call for a request that fits a page, and starts from the cursor given', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { items: rows(0, 20), next_cursor: 'c1' }));
    await expect(vaultList('/entries', 20, 'start')).resolves.toHaveLength(20);
    expect(urls()).toEqual(['/entries?limit=20&cursor=start']);
  });

  it('reads an empty page with a cursor as the end rather than asking again', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { items: [], next_cursor: 'c1' }));
    await expect(vaultList('/persons', 200)).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lets a failed page through, rows before it included in nothing', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, { items: rows(0, 100), next_cursor: 'c1' }))
      .mockResolvedValueOnce(answer(409, { error: 'session_mismatch' }));
    await expect(vaultList('/entries', 150)).rejects.toThrow('session_mismatch [code=409]');
  });
});

describe('vaultPost', () => {
  it('posts JSON, an empty object by default', async () => {
    fetchMock.mockResolvedValue(answer(200, { format: 'x' }));
    await expect(vaultPost('/export')).resolves.toEqual({ format: 'x' });
    expect(fetchMock).toHaveBeenCalledWith('https://worker.example.test/vault/v1/export', {
      method: 'POST',
      headers: { authorization: 'Bearer jwt-1', 'x-goodparts-expected-uid': 'user-1', 'content-type': 'application/json' },
      body: '{}',
    });
    await vaultPost('/export', { a: 1 });
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ body: '{"a":1}' });
  });

  it('refuses a write pinned to another account as session_mismatch, before any request', async () => {
    fetchMock.mockResolvedValue(answer(200, { id: 'x' }));
    await expect(vaultPost('/entries', {}, 'user-2')).rejects.toMatchObject({ message: 'session_mismatch', code: '28000' });
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(vaultPost('/entries', {}, 'user-1')).resolves.toEqual({ id: 'x' });
    await expect(vaultPost('/entries', {}, null)).resolves.toEqual({ id: 'x' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rethrows the vault's account_mismatch as session_mismatch, so callers handle the server's pin as the phone's", async () => {
    fetchMock.mockResolvedValueOnce(answer(409, { error: 'account_mismatch' }));
    // The uid and the token are read in two steps; the vault caught a session that changed between them.
    await expect(vaultPost('/entries', {}, 'user-1')).rejects.toMatchObject({ message: 'session_mismatch', code: '28000' });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ headers: { 'x-goodparts-expected-uid': 'user-1' } });
    // Any other 409 keeps the PostgREST shape.
    fetchMock.mockResolvedValueOnce(answer(409, { error: 'trial_exhausted' }));
    await expect(vaultPost('/entries', {}, 'user-1')).rejects.toThrow('trial_exhausted [code=409]');
  });
});

describe('helpers', () => {
  it('createdCursorBefore is the vault cursor for created_at strictly before the stamp', () => {
    const cursor = createdCursorBefore('2026-10-08T11:00:00.123456+00:00');
    const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    expect(decoded).toEqual({ k: 'c', c: '2026-10-08T11:00:00.123456+00:00', i: '00000000-0000-0000-0000-000000000000' });
    expect(cursor).not.toMatch(/[+/=]/);
  });

  it('isVaultNotFound recognises the 404 shape alone', () => {
    expect(isVaultNotFound(new Error('not_found [code=404]'))).toBe(true);
    expect(isVaultNotFound(new Error('not_found [code=409]'))).toBe(false);
    expect(isVaultNotFound('not_found [code=404]')).toBe(false);
  });
});
