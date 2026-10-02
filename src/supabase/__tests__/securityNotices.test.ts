/**
 * The in-app security notice's two calls (GOO-913), driven through the recording Supabase fake:
 * the RPC names and arguments, the expected-caller header, the parsing, and what is reported:
 * an old server's read is a breadcrumb, never a Sentry event.
 */
import * as Sentry from '@sentry/react-native';
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';
import { NoSupabaseSessionError } from '../sessionRead';

const mockFake = createFakeSupabase();
const mockSession = { fail: null as unknown };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('u1')),
}));

import { acknowledgeSecurityNotice, fetchCurrentSecurityNotice } from '../securityNotices';

const captureException = Sentry.captureException as jest.Mock;
const addBreadcrumb = Sentry.addBreadcrumb as jest.Mock;

const ROW = {
  id: 7,
  title: 'Important',
  body: 'Body.',
  severity: 'important',
  url: null,
  starts_at: '2026-10-02T12:00:00+00:00',
  published_at: '2026-10-02T12:00:00+00:00',
  acked_at: null,
};

function onlyCall(name: string): FakeCall {
  const matching = mockFake.calls.filter(rpc(name));
  expect(matching).toHaveLength(1);
  return matching[0];
}

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

beforeEach(() => {
  mockFake.reset();
  captureException.mockClear();
  addBreadcrumb.mockClear();
  mockSession.fail = null;
});

describe('fetchCurrentSecurityNotice', () => {
  it('reads this app’s notice for the stated account', async () => {
    mockFake.on(rpc('current_security_notice'), { data: [ROW] });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({
      ok: true,
      value: { id: 7, title: 'Important', body: 'Body.', severity: 'important', url: null, ackedAt: null },
    });
    const call = onlyCall('current_security_notice');
    expect(call.args).toEqual([{ p_app: 'goodparts' }]);
    expect(callerHeader(call)).toBe('u1');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('reads no live notice as null', async () => {
    mockFake.on(rpc('current_security_notice'), { data: [] });
    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: true, value: null });
  });

  it('is unavailable on an old server, with a breadcrumb and no Sentry event', async () => {
    mockFake.on(rpc('current_security_notice'), { error: { code: 'PGRST202', message: 'Could not find the function' } });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'unavailable' });
    expect(captureException).not.toHaveBeenCalled();
    expect(addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ category: 'security-notice' }));
  });

  it('reports a response this build cannot read', async () => {
    mockFake.on(rpc('current_security_notice'), { data: { not: 'rows' } });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'fetchCurrentSecurityNotice', reason: 'failed' },
    });
  });

  it('reports a server error it does not know, under its message', async () => {
    mockFake.on(rpc('current_security_notice'), { error: { code: 'XX000', message: 'boom' } });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException.mock.calls[0][0].message).toBe('fetchCurrentSecurityNotice: boom');
  });

  it('reports an error with no message as unknown', async () => {
    mockFake.on(rpc('current_security_notice'), { error: { code: 'XX000' } });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException.mock.calls[0][0].message).toBe('fetchCurrentSecurityNotice: unknown error');
  });

  it('is failed when the network drops the read, with a breadcrumb and no Sentry event', async () => {
    // Runs on every launch and foreground: an offline device must not send an exception each time.
    mockFake.on(rpc('current_security_notice'), { error: { code: '', message: 'TypeError: Network request failed' } });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).not.toHaveBeenCalled();
    expect(addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'security-notice', level: 'info', data: { flow: 'fetchCurrentSecurityNotice' } }),
    );
  });

  it('is no_session without a session, and does not report it', async () => {
    mockSession.fail = new NoSupabaseSessionError();

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'no_session' });
    expect(mockFake.calls).toHaveLength(0);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is session_changed when the session moved, and does not report it', async () => {
    mockFake.on(rpc('current_security_notice'), { error: { code: '28000', message: 'session_mismatch' } });

    await expect(fetchCurrentSecurityNotice('u1')).resolves.toEqual({ ok: false, failure: 'session_changed' });
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe('acknowledgeSecurityNotice', () => {
  it('acknowledges the notice for the stated account and returns when it was recorded', async () => {
    mockFake.on(rpc('ack_security_notice'), { data: '2026-10-02T13:00:00+00:00' });

    await expect(acknowledgeSecurityNotice(7, 'u1')).resolves.toEqual({ ok: true, value: '2026-10-02T13:00:00+00:00' });
    const call = onlyCall('ack_security_notice');
    expect(call.args).toEqual([{ p_notice_id: 7 }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('is not_found for a notice the server does not know, and does not report it', async () => {
    mockFake.on(rpc('ack_security_notice'), { error: { code: 'P0002', message: 'unknown_security_notice' } });

    await expect(acknowledgeSecurityNotice(7, 'u1')).resolves.toEqual({ ok: false, failure: 'not_found' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('reports an ack the server has no function for: the read found a notice, so it should', async () => {
    mockFake.on(rpc('ack_security_notice'), { error: { code: '42883', message: 'function does not exist' } });

    await expect(acknowledgeSecurityNotice(7, 'u1')).resolves.toEqual({ ok: false, failure: 'unavailable' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'acknowledgeSecurityNotice', reason: 'missing_rpc' },
    });
  });

  it('is failed on a thrown network error, with a breadcrumb and no Sentry event', async () => {
    mockFake.on(rpc('ack_security_notice'), () => {
      throw new TypeError('Network request failed');
    });

    await expect(acknowledgeSecurityNotice(7, 'u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).not.toHaveBeenCalled();
    expect(addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'security-notice', data: { flow: 'acknowledgeSecurityNotice' } }),
    );
  });

  it('reports a thrown error that is not the network, keeping the error', async () => {
    const bug = new Error('boom');
    mockFake.on(rpc('ack_security_notice'), () => {
      throw bug;
    });

    await expect(acknowledgeSecurityNotice(7, 'u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(bug, {
      tags: { flow: 'acknowledgeSecurityNotice', reason: 'failed' },
    });
  });
});
