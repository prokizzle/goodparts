/**
 * The server account export (GOO-892), driven through the recording Supabase fake: the RPC call,
 * the expected-caller header, the response check and the error mapping, including the old-server
 * case where the RPC does not exist yet.
 */
import * as Sentry from '@sentry/react-native';
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';
import { NoSupabaseSessionError } from '../sessionRead';
import { ACCOUNT_EXPORT_FORMAT } from '../accountExportRpc';

const mockFake = createFakeSupabase();
const mockSession = { fail: null as unknown };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('u1')),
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

function onlyCall(): FakeCall {
  const matching = mockFake.calls.filter(rpc('export_account_data'));
  expect(matching).toHaveLength(1);
  return matching[0];
}

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

beforeEach(() => {
  mockFake.reset();
  captureException.mockClear();
  mockSession.fail = null;
});

describe('fetchAccountExport', () => {
  it('reads the stated account\'s export and returns the server document', async () => {
    mockFake.on(rpc('export_account_data'), { data: DOC });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: true, document: DOC });
    const call = onlyCall();
    expect(call.args).toEqual([]);
    expect(callerHeader(call)).toBe('u1');
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each(['PGRST202', '42883'])('is unavailable when the server has no such RPC (%s), and reports it', async (code) => {
    mockFake.on(rpc('export_account_data'), { error: { message: 'Could not find the function', code } });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'unavailable' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'fetchAccountExport', reason: 'missing_rpc' },
    });
  });

  it('is session_changed when the session moved to another account, without reporting it', async () => {
    mockFake.on(rpc('export_account_data'), { error: { message: 'session_mismatch', code: '28000' } });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'session_changed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is session_changed when the document names another account', async () => {
    mockFake.on(rpc('export_account_data'), { data: { ...DOC, account: { id: 'u2' } } });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'session_changed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is no_session when the device has no server account, without calling the RPC', async () => {
    mockSession.fail = new NoSupabaseSessionError();

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'no_session' });
    expect(mockFake.calls).toHaveLength(0);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('fails, and reports, when the document cannot be read', async () => {
    mockFake.on(rpc('export_account_data'), { data: { ...DOC, format: 'other' } });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'fetchAccountExport returned a response this build cannot read' }),
      { tags: { flow: 'fetchAccountExport', reason: 'failed' } },
    );
  });

  it('fails, and reports the server message, on any other error', async () => {
    mockFake.on(rpc('export_account_data'), { error: { message: 'canceling statement due to statement timeout', code: '57014' } });

    await expect(fetchAccountExport('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'fetchAccountExport: canceling statement due to statement timeout' }),
      { tags: { flow: 'fetchAccountExport', reason: 'failed' } },
    );
  });

  it('fails, and reports a generic message, on an error with no message', async () => {
    mockFake.on(rpc('export_account_data'), { error: { code: '57014' } });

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
