/**
 * Live entry status and prompt changes (src/supabase/journalRealtime.ts, GOO-743). The Supabase
 * client and the vault's GET are faked; the channel's status callback and change handlers are
 * driven by hand. vaultReads.test.ts holds the refetch ordering.
 */
import { createFakeSupabase, type FakeChannel } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  // A getter: the module-under-test import is hoisted above mockFake, so read it at call time.
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));
const mockGet = jest.fn();
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultGet: (...args: unknown[]) => mockGet(...args),
}));

import { subscribeEntryStatus, subscribePrompts, getEntryStatus } from '../journalRealtime';

let warn: jest.SpyInstance;

beforeEach(() => {
  mockFake.reset();
  mockGet.mockReset();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

function onlyChannel(): FakeChannel {
  expect(mockFake.channels).toHaveLength(1);
  return mockFake.channels[0];
}

describe('subscribeEntryStatus', () => {
  it('does not open a channel without a session, so RLS cannot silently drop updates', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(subscribeEntryStatus('e1', jest.fn())).rejects.toThrow('no session');
    expect(mockFake.channels).toHaveLength(0);
  });

  it("listens for UPDATEs to this entry's row and refetches it from the vault, never handing on the payload", async () => {
    const onChange = jest.fn();
    await subscribeEntryStatus('e1', onChange);
    const channel = onlyChannel();
    expect(channel.name).toMatch(/^entry:e1:\d+$/);
    expect(channel.listeners).toHaveLength(1);
    expect(channel.listeners[0].filter).toEqual({
      event: 'UPDATE',
      schema: 'public',
      table: 'entries',
      filter: 'id=eq.e1',
    });
    const opened = { id: 'e1', status: 'enriched', reflection: 'opened' };
    mockGet.mockResolvedValueOnce({ entry: opened });
    channel.listeners[0].handler({ new: { id: 'e1', status: 'enriched', reflection: null }, old: {} });
    await new Promise(process.nextTick);
    expect(mockGet).toHaveBeenCalledWith('/entries/e1');
    expect(onChange).toHaveBeenCalledWith(opened);
  });

  it('gives every subscription a fresh topic, so re-subscribing the same entry never reuses a subscribed channel', async () => {
    await subscribeEntryStatus('e1', jest.fn());
    await subscribeEntryStatus('e1', jest.fn());
    const [first, second] = mockFake.channels;
    expect(first.name).not.toBe(second.name);
    expect(first.name.startsWith('entry:e1:')).toBe(true);
    expect(second.name.startsWith('entry:e1:')).toBe(true);
  });

  it.each(['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'])('reports %s to onError and logs it', async (status) => {
    const onError = jest.fn();
    await subscribeEntryStatus('e1', jest.fn(), onError);
    onlyChannel().status?.(status);
    expect(onError).toHaveBeenCalledWith(status);
    expect(warn).toHaveBeenCalledWith(`subscribeEntryStatus: channel ${status} for entry e1`);
  });

  it('stays quiet on a healthy SUBSCRIBED status', async () => {
    const onError = jest.fn();
    await subscribeEntryStatus('e1', jest.fn(), onError);
    onlyChannel().status?.('SUBSCRIBED');
    expect(onError).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('still logs a channel failure when the caller gave no onError', async () => {
    await subscribeEntryStatus('e1', jest.fn());
    expect(() => onlyChannel().status?.('CHANNEL_ERROR')).not.toThrow();
    expect(warn).toHaveBeenCalledWith('subscribeEntryStatus: channel CHANNEL_ERROR for entry e1');
  });

  it('resolves to an unsubscribe that removes the channel', async () => {
    const unsubscribe = await subscribeEntryStatus('e1', jest.fn());
    expect(mockFake.removedChannels).toHaveLength(0);
    unsubscribe();
    expect(mockFake.removedChannels).toEqual([onlyChannel()]);
  });
});

describe('subscribePrompts', () => {
  it('does not open a channel without a session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(subscribePrompts(jest.fn())).rejects.toThrow('no session');
    expect(mockFake.channels).toHaveLength(0);
  });

  it('fires onChange for any change to the prompts table, on a unique topic', async () => {
    const onChange = jest.fn();
    await subscribePrompts(onChange);
    await subscribePrompts(jest.fn());
    const [first, second] = mockFake.channels;
    expect(first.name).toMatch(/^prompts:\d+$/);
    expect(first.name).not.toBe(second.name);
    expect(first.listeners[0].filter).toEqual({ event: '*', schema: 'public', table: 'prompts' });
    first.listeners[0].handler({ eventType: 'INSERT', new: { id: 'p1' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith();
  });

  it('reloads on every (re)subscribe, since postgres_changes does not replay events missed while disconnected', async () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    await subscribePrompts(onChange, onError);
    const channel = onlyChannel();
    channel.status?.('SUBSCRIBED');
    channel.status?.('SUBSCRIBED');
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();
  });

  it.each(['CHANNEL_ERROR', 'TIMED_OUT'])('reports %s to onError and logs it', async (status) => {
    const onChange = jest.fn();
    const onError = jest.fn();
    await subscribePrompts(onChange, onError);
    onlyChannel().status?.(status);
    expect(onError).toHaveBeenCalledWith(status);
    expect(onChange).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(`subscribePrompts: channel ${status}`);
  });

  it('does not surface CLOSED, the status its own unsubscribe produces', async () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    await subscribePrompts(onChange, onError);
    onlyChannel().status?.('CLOSED');
    expect(onError).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('still logs a channel failure when the caller gave no onError', async () => {
    await subscribePrompts(jest.fn());
    expect(() => onlyChannel().status?.('TIMED_OUT')).not.toThrow();
    expect(warn).toHaveBeenCalledWith('subscribePrompts: channel TIMED_OUT');
  });

  it('resolves to an unsubscribe that removes the channel', async () => {
    const unsubscribe = await subscribePrompts(jest.fn());
    unsubscribe();
    expect(mockFake.removedChannels).toEqual([onlyChannel()]);
  });
});

describe('getEntryStatus', () => {
  it("reads the vault's opened copy of the one entry, and a 404 as null", async () => {
    const row = { id: 'e1', status: 'transcribing' };
    mockGet.mockResolvedValueOnce({ entry: row });
    await expect(getEntryStatus('e1')).resolves.toEqual(row);
    expect(mockGet).toHaveBeenCalledWith('/entries/e1');
    mockGet.mockRejectedValueOnce(new Error('not_found [code=404]'));
    await expect(getEntryStatus('missing')).resolves.toBeNull();
    expect(mockFake.calls).toHaveLength(0);
  });

  it('does not query without a session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(getEntryStatus('e1')).rejects.toThrow('no session');
    expect(mockGet).not.toHaveBeenCalled();
  });
});
