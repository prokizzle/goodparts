/**
 * In-app privacy requests (GOO-668 C3), driven through the recording Supabase fake: the two RPC
 * calls, the expected-caller header, the response parsing and the error mapping, including the
 * old-server case where the RPC does not exist yet.
 */
import * as Sentry from '@sentry/react-native';
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';
import { NoSupabaseSessionError } from '../sessionRead';

const mockFake = createFakeSupabase();
const mockSession = { fail: null as unknown };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('u1')),
}));

import { listPrivacyRequests, submitPrivacyRequest } from '../privacyRequests';

const captureException = Sentry.captureException as jest.Mock;

const RECEIPT = {
  ref: 'RR-ABCDE-FGHJK',
  kind: 'delete',
  received_at: '2026-10-01T17:00:00+00:00',
  acknowledged_at: '2026-10-01T17:00:00+00:00',
  ack_due_at: '2026-10-15T17:00:00+00:00',
  due_at: '2026-11-15T17:00:00+00:00',
};

const row = (overrides: Record<string, unknown> = {}) => ({
  ref: 'RR-ABCDE-FGHJK',
  kind: 'access',
  channel: 'in_app',
  received_at: '2026-10-01T17:00:00+00:00',
  acknowledged_at: '2026-10-01T17:00:00+00:00',
  ack_due_at: '2026-10-15T17:00:00+00:00',
  due_at: '2026-11-15T17:00:00+00:00',
  extended: false,
  responded_at: null,
  outcome: null,
  appeal_received_at: null,
  appeal_due_at: null,
  appeal_decided_at: null,
  appeal_outcome: null,
  ...overrides,
});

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
  mockSession.fail = null;
});

describe('submitPrivacyRequest', () => {
  it('files the kind for the stated account and returns the receipt', async () => {
    mockFake.on(rpc('submit_rights_request'), { data: RECEIPT });

    await expect(submitPrivacyRequest('delete', 'u1')).resolves.toEqual({
      ok: true,
      value: {
        ref: 'RR-ABCDE-FGHJK',
        kind: 'delete',
        receivedAt: '2026-10-01T17:00:00+00:00',
        dueAt: '2026-11-15T17:00:00+00:00',
      },
    });
    const call = onlyCall('submit_rights_request');
    expect(call.args).toEqual([{ p_kind: 'delete' }]);
    expect(callerHeader(call)).toBe('u1');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is rate_limited on the sixth request of the day, and does not report it', async () => {
    mockFake.on(rpc('submit_rights_request'), {
      error: { message: 'rights_request_rate_limited', code: 'P0001', hint: 'At most 5 privacy requests a day from one account.' },
    });

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'rate_limited' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each(['PGRST202', '42883'])('is unavailable when the server has no such RPC (%s), and reports it', async (code) => {
    mockFake.on(rpc('submit_rights_request'), { error: { message: 'Could not find the function', code } });

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'unavailable' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'submitPrivacyRequest', reason: 'missing_rpc' },
    });
  });

  it('is session_changed when the session moved to another account', async () => {
    mockFake.on(rpc('submit_rights_request'), { error: { message: 'session_mismatch', code: '28000' } });

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'session_changed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is no_session when the device has no server account, without calling the RPC', async () => {
    mockSession.fail = new NoSupabaseSessionError();

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'no_session' });
    expect(mockFake.calls).toHaveLength(0);
  });

  it('fails, and reports, when the receipt cannot be read', async () => {
    mockFake.on(rpc('submit_rights_request'), { data: { ...RECEIPT, kind: 'other' } });

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'submitPrivacyRequest returned a response this build cannot read' }),
      { tags: { flow: 'submitPrivacyRequest', reason: 'failed' } },
    );
  });

  it('fails, and reports the server message, on any other error', async () => {
    mockFake.on(rpc('submit_rights_request'), { error: { message: 'canceling statement due to statement timeout', code: '57014' } });

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'submitPrivacyRequest: canceling statement due to statement timeout' }),
      { tags: { flow: 'submitPrivacyRequest', reason: 'failed' } },
    );
  });

  it('fails, and reports the thrown error itself, when the session read throws', async () => {
    const offline = new Error('Network request failed');
    mockSession.fail = offline;

    await expect(submitPrivacyRequest('access', 'u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(offline, { tags: { flow: 'submitPrivacyRequest', reason: 'failed' } });
  });
});

describe('listPrivacyRequests', () => {
  it('reads the stated account\'s requests and maps each one', async () => {
    mockFake.on(rpc('my_rights_requests'), {
      data: [
        row({
          kind: 'delete',
          extended: true,
          responded_at: '2026-10-20T00:00:00+00:00',
          outcome: 'fulfilled',
          appeal_received_at: '2026-10-21T00:00:00+00:00',
          appeal_due_at: '2026-12-05T00:00:00+00:00',
          appeal_decided_at: '2026-10-25T00:00:00+00:00',
          appeal_outcome: 'upheld',
        }),
        row({ channel: 'email' }),
      ],
    });

    await expect(listPrivacyRequests('u1')).resolves.toEqual({
      ok: true,
      value: [
        {
          ref: 'RR-ABCDE-FGHJK',
          kind: 'delete',
          receivedAt: '2026-10-01T17:00:00+00:00',
          dueAt: '2026-11-15T17:00:00+00:00',
          extended: true,
          respondedAt: '2026-10-20T00:00:00+00:00',
          outcome: 'fulfilled',
          appealReceivedAt: '2026-10-21T00:00:00+00:00',
          appealDueAt: '2026-12-05T00:00:00+00:00',
          appealDecidedAt: '2026-10-25T00:00:00+00:00',
          appealOutcome: 'upheld',
        },
        {
          ref: 'RR-ABCDE-FGHJK',
          kind: 'access',
          receivedAt: '2026-10-01T17:00:00+00:00',
          dueAt: '2026-11-15T17:00:00+00:00',
          extended: false,
          respondedAt: null,
          outcome: null,
          appealReceivedAt: null,
          appealDueAt: null,
          appealDecidedAt: null,
          appealOutcome: null,
        },
      ],
    });
    const call = onlyCall('my_rights_requests');
    expect(call.args).toEqual([]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('keeps a kind this build does not know, rather than hiding the request', async () => {
    mockFake.on(rpc('my_rights_requests'), { data: [row({ kind: 'other', outcome: 'something_new' })] });

    const result = await listPrivacyRequests('u1');
    expect(result).toEqual({ ok: true, value: [expect.objectContaining({ kind: 'other', outcome: 'something_new' })] });
  });

  it('is unavailable on an old server', async () => {
    mockFake.on(rpc('my_rights_requests'), { error: { message: 'no function', code: 'PGRST202' } });

    await expect(listPrivacyRequests('u1')).resolves.toEqual({ ok: false, failure: 'unavailable' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'listPrivacyRequests', reason: 'missing_rpc' },
    });
  });

  it('fails, and still reports, on an error with no message at all', async () => {
    mockFake.on(rpc('my_rights_requests'), { error: { code: '57014' } });

    await expect(listPrivacyRequests('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'listPrivacyRequests: unknown error' }),
      { tags: { flow: 'listPrivacyRequests', reason: 'failed' } },
    );
  });

  it('fails when the answer cannot be read', async () => {
    mockFake.on(rpc('my_rights_requests'), { data: { not: 'a list' } });

    await expect(listPrivacyRequests('u1')).resolves.toEqual({ ok: false, failure: 'failed' });
  });
});
