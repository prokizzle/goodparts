/**
 * The server account export (GOO-892), through the vault's /export (GOO-1034 PR4): the call held to
 * vault_reads and pinned to the stated account, the response check and the error mapping. Only the
 * vault POST and the session read are faked; the failure mapping and isVaultUnavailable run for real.
 */
import * as Sentry from '@sentry/react-native';
import { NoSupabaseSessionError } from '../sessionRead';
import { ACCOUNT_EXPORT_FORMAT } from '../accountExportRpc';
import { fromPostgrestError } from '../../utils/errors';

const mockSession = { fail: null as unknown };
const mockPost = jest.fn();

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../config', () => ({
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('u1')),
}));
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultPost: (...args: unknown[]) => mockPost(...args),
}));

import { fetchAccountExport } from '../accountExport';

const captureException = Sentry.captureException as jest.Mock;

const DOC = {
  format: ACCOUNT_EXPORT_FORMAT,
  format_version: 1,
  exported_at: '2026-10-02T17:00:00+00:00',
  account: { id: 'u1', is_anonymous: true },
  entries: [],
};

/** An error answer as vaultClient rethrows it: `<code> [code=<status>...]`. */
function vaultError(message: string, code: string, details: string | null = null): Error {
  return fromPostgrestError({ message, code, details });
}

beforeEach(() => {
  mockPost.mockReset();
  captureException.mockClear();
  mockSession.fail = null;
});

describe('fetchAccountExport', () => {
  it('reads the stated account\'s export from the vault, held to vault_reads, and returns the document', async () => {
    mockPost.mockResolvedValue(DOC);

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: true, document: DOC });
    expect(mockPost).toHaveBeenCalledWith('/export', {}, 'u1', 'vault_reads');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('fails, and reports it tagged apart, when the vault is switched off', async () => {
    const off = vaultError('vault_unavailable', '503', 'vault_reads');
    mockPost.mockRejectedValue(off);

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(off, { tags: { flow: 'fetchAccountExport', reason: 'vault_unavailable' } });
  });

  it('is unavailable when the server behind the vault has no such RPC, and reports it', async () => {
    mockPost.mockRejectedValue(Object.assign(vaultError('Could not find the function', 'PGRST202'), { code: 'PGRST202' }));

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'unavailable' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'fetchAccountExport', reason: 'missing_rpc' },
    });
  });

  it('is session_changed when the session moved to another account, without reporting it', async () => {
    mockPost.mockRejectedValue(Object.assign(new Error('session_mismatch'), { code: '28000' }));

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'session_changed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is session_changed when the document names another account', async () => {
    mockPost.mockResolvedValue({ ...DOC, account: { id: 'u2' } });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'session_changed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is no_session when the device has no server account, without calling the vault', async () => {
    mockSession.fail = new NoSupabaseSessionError();

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'no_session' });
    expect(mockPost).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });

  it('fails, and reports, when the document cannot be read', async () => {
    mockPost.mockResolvedValue({ ...DOC, format: 'other' });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'fetchAccountExport returned a response this build cannot read' }),
      { tags: { flow: 'fetchAccountExport', reason: 'failed' } },
    );
  });

  it('fails, and reports the error itself, on any other vault answer', async () => {
    const timeout = vaultError('canceling statement due to statement timeout', '500');
    mockPost.mockRejectedValue(timeout);

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(timeout, { tags: { flow: 'fetchAccountExport', reason: 'failed' } });
  });

  it('fails, and reports a generic message, on a thrown value with no message', async () => {
    mockPost.mockRejectedValue({ code: '57014' });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'fetchAccountExport: unknown error' }),
      { tags: { flow: 'fetchAccountExport', reason: 'failed' } },
    );
  });

  it('fails, and reports the thrown error itself, when the session read throws', async () => {
    const offline = new Error('Network request failed');
    mockSession.fail = offline;

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(offline, { tags: { flow: 'fetchAccountExport', reason: 'failed' } });
  });
});
