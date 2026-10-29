/**
 * The look-back push switch's client calls (GOO-603), driven through the recording Supabase fake.
 */
import { createFakeSupabase, opArgs, rpc, table, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();

jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'u1'),
}));

import { deviceTimeZone, loadPartMonthPush, setPartMonthPush } from '../partMonthPush';

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

beforeEach(() => mockFake.reset());
afterEach(() => jest.restoreAllMocks());

describe('deviceTimeZone', () => {
  it('is the runtime\'s IANA zone', () => {
    expect(deviceTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it('is null when the runtime names none', () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ timeZone: '' }),
    } as unknown as Intl.DateTimeFormat);
    expect(deviceTimeZone()).toBeNull();
  });

  it('is null when the runtime throws', () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('no Intl');
    });
    expect(deviceTimeZone()).toBeNull();
  });
});

describe('loadPartMonthPush', () => {
  it('reads the account\'s opt-in', async () => {
    mockFake.on(table('profiles'), { data: { part_month_push: true } });
    await expect(loadPartMonthPush('u1')).resolves.toBe(true);
    const call = mockFake.calls[0];
    expect(opArgs(call, 'select')).toEqual(['part_month_push']);
    expect(opArgs(call, 'eq')).toEqual(['user_id', 'u1']);
  });

  it('reads an account with no profile row as off', async () => {
    mockFake.on(table('profiles'), { data: null });
    await expect(loadPartMonthPush('u1')).resolves.toBe(false);
  });

  it('rejects on a failed read', async () => {
    mockFake.on(table('profiles'), { data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(loadPartMonthPush('u1')).rejects.toThrow('permission denied');
  });
});

describe('setPartMonthPush', () => {
  it('sends the switch and this phone\'s zone, pinned to the account', async () => {
    mockFake.on(rpc('set_part_month_push'), { data: true });
    await expect(setPartMonthPush(true, 'u1')).resolves.toBe(true);
    const [call] = mockFake.calls.filter(rpc('set_part_month_push'));
    expect(call.args[0]).toEqual({ p_enabled: true, p_time_zone: deviceTimeZone() });
    expect(callerHeader(call)).toBe('u1');
  });

  it('rejects on a refusal', async () => {
    mockFake.on(rpc('set_part_month_push'), { error: { message: 'session_mismatch', code: '42501' } });
    await expect(setPartMonthPush(false, 'u1')).rejects.toThrow('session_mismatch');
  });

  it('rejects on an answer it cannot read', async () => {
    mockFake.on(rpc('set_part_month_push'), { data: null });
    await expect(setPartMonthPush(false, 'u1')).rejects.toThrow('unexpected response');
  });
});
