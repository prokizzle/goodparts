/**
 * The kill switch read (GOO-1019), driven through the recording Supabase fake: the RPC name and
 * argument, the expected-caller header, the parsing, and the three outcomes. An old server and a
 * dropped connection are breadcrumbs, never Sentry events.
 */
import * as Sentry from '@sentry/react-native';
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';
import { NoSupabaseSessionError } from '../sessionRead';
import { isKillSwitchKey, parseKillSwitchRows } from '../killSwitchRpc';

const mockFake = createFakeSupabase();
const mockSession = { fail: null as unknown };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('u1')),
}));

import { fetchKillSwitches } from '../killSwitches';

const captureException = Sentry.captureException as jest.Mock;
const addBreadcrumb = Sentry.addBreadcrumb as jest.Mock;

function onlyCall(): FakeCall {
  const matching = mockFake.calls.filter(rpc('current_kill_switches'));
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

describe('fetchKillSwitches', () => {
  it('reads this app’s switches for the stated account', async () => {
    mockFake.on(rpc('current_kill_switches'), {
      data: [
        { key: 'paywall', enabled: true },
        { key: 'recording', enabled: false },
        { key: 'cloud_voice', enabled: true },
      ],
    });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({
      kind: 'read',
      rows: { paywall: true, recording: false, cloud_voice: true },
    });
    const call = onlyCall();
    expect(call.args).toEqual([{ p_app: 'goodparts' }]);
    expect(callerHeader(call)).toBe('u1');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('leaves out a key the server did not return, and skips a key this build does not know', async () => {
    mockFake.on(rpc('current_kill_switches'), {
      data: [
        { key: 'cloud_voice', enabled: false },
        { key: 'some_future_switch', enabled: false },
      ],
    });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'read', rows: { cloud_voice: false } });
  });

  it('is unavailable on an old server, with a breadcrumb and no Sentry event', async () => {
    mockFake.on(rpc('current_kill_switches'), { error: { code: 'PGRST202', message: 'Could not find the function' } });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'unavailable' });
    expect(captureException).not.toHaveBeenCalled();
    expect(addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ category: 'kill-switches' }));
  });

  it('is failed when the network drops the read, with a breadcrumb and no Sentry event', async () => {
    mockFake.on(rpc('current_kill_switches'), { error: { code: '', message: 'TypeError: Network request failed' } });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException).not.toHaveBeenCalled();
    expect(addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'kill-switches', message: 'no connection to the server' }),
    );
  });

  it('is failed on a thrown network error, without a Sentry event', async () => {
    mockFake.on(rpc('current_kill_switches'), () => {
      throw new TypeError('Network request failed');
    });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is failed without a session, sends nothing, and does not report it', async () => {
    mockSession.fail = new NoSupabaseSessionError();

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(mockFake.calls).toHaveLength(0);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('is failed when the session moved under the read, and does not report it', async () => {
    mockFake.on(rpc('current_kill_switches'), { error: { code: '28000', message: 'session_mismatch' } });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('reports a response this build cannot read, as failed', async () => {
    mockFake.on(rpc('current_kill_switches'), { data: [{ key: 'paywall', enabled: 'no' }] });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'fetchKillSwitches' } });
  });

  it('reports a server error it does not know, under its message', async () => {
    mockFake.on(rpc('current_kill_switches'), { error: { code: 'XX000', message: 'boom' } });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException.mock.calls[0][0].message).toBe('fetchKillSwitches: boom');
  });

  it('reports an error with no message as unknown', async () => {
    mockFake.on(rpc('current_kill_switches'), { error: { code: 'XX000' } });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException.mock.calls[0][0].message).toBe('fetchKillSwitches: unknown error');
  });

  it('reports a thrown error that is not the network, keeping the error', async () => {
    const bug = new Error('boom');
    mockFake.on(rpc('current_kill_switches'), () => {
      throw bug;
    });

    await expect(fetchKillSwitches('u1')).resolves.toEqual({ kind: 'failed' });
    expect(captureException).toHaveBeenCalledWith(bug, { tags: { flow: 'fetchKillSwitches' } });
  });
});

describe('parseKillSwitchRows', () => {
  it('reads an empty answer as no rows', () => {
    expect(parseKillSwitchRows([])).toEqual({});
  });

  it('refuses anything that is not a list of (key, enabled) rows', () => {
    expect(parseKillSwitchRows(null)).toBeNull();
    expect(parseKillSwitchRows({ key: 'paywall', enabled: true })).toBeNull();
    expect(parseKillSwitchRows([null])).toBeNull();
    expect(parseKillSwitchRows([{ key: 7, enabled: true }])).toBeNull();
  });
});

describe('isKillSwitchKey', () => {
  it('knows the three switches and nothing else', () => {
    expect(['paywall', 'recording', 'cloud_voice'].every(isKillSwitchKey)).toBe(true);
    expect(isKillSwitchKey('voice')).toBe(false);
    expect(isKillSwitchKey(null)).toBe(false);
  });
});
