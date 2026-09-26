/**
 * GOO-763: the reflection is written after the entry is already 'enriched'. Drives the real
 * watcher with only the Supabase calls and Sentry mocked, and a store that applies rows with the
 * same helper journalStore.watchReflection uses.
 */
import * as Sentry from '@sentry/react-native';

import { withEntryReflection } from '../entryReflection';
import type { FSEntry } from '../journalStoreTypes';
import { createReflectionWatcher } from '../reflectionWatcher';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

type Row = { status: string; reflection?: string | null };
const mockGetEntryStatus = jest.fn<Promise<Row | null>, [string]>();
const mockSubscribe = jest.fn<Promise<() => void>, [string, (row: Row) => void, (reason: string) => void]>();
jest.mock('../../supabase/journal', () => ({
  getEntryStatus: (id: string) => mockGetEntryStatus(id),
  subscribeEntryStatus: (id: string, onChange: (row: Row) => void, onError: (reason: string) => void) =>
    mockSubscribe(id, onChange, onError),
}));

const ENTRY = 'entry-1';
const WINDOW_MS = 10 * 60_000;
const POLL_MS = 4_000;
let realtime: ((row: Row) => void) | null;
let channelError: ((reason: string) => void) | null;
const channelUnsub = jest.fn();
let sessionCurrent: boolean;
let entries: FSEntry[];
let storeWrites: number;

function start(untilMs = Date.now() + WINDOW_MS) {
  return createReflectionWatcher({
    entryId: ENTRY,
    session: { uid: 'user-1', isCurrent: () => sessionCurrent, write: (apply) => (apply(), true) },
    untilMs,
    applyReflection: (reflection) => {
      const next = withEntryReflection(entries, ENTRY, reflection);
      if (!next) return;
      storeWrites += 1;
      entries = next;
    },
  });
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const reflectionInStore = () => entries[0].analysis?.reflection;

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
  jest.clearAllMocks();
  realtime = null;
  channelError = null;
  sessionCurrent = true;
  storeWrites = 0;
  entries = [{ id: ENTRY, transcript: '', status: 'enriched', analysis: { summary: 'A recap.' } }];
  mockSubscribe.mockImplementation(async (_id, onChange, onError) => {
    realtime = onChange;
    channelError = onError;
    return channelUnsub;
  });
  mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: null });
});

describe('reflection watcher', () => {
  it('applies a reflection a later UPDATE carries to an entry that finished without one', async () => {
    start();
    await flush();
    expect(mockSubscribe).toHaveBeenCalledWith(ENTRY, expect.any(Function), expect.any(Function));
    expect(reflectionInStore()).toBeUndefined();

    realtime?.({ status: 'enriched', reflection: 'A part of you kept watch.' });

    expect(reflectionInStore()).toBe('A part of you kept watch.');
    expect(entries[0].analysis?.summary).toBe('A recap.');
    expect(storeWrites).toBe(1);
  });

  it('does no store work when the same row repeats', async () => {
    start();
    await flush();
    const row = { status: 'enriched', reflection: 'A part of you kept watch.' };
    realtime?.(row);
    realtime?.(row);
    expect(storeWrites).toBe(1);
  });

  it('clears a reflection a reanalysis took away', async () => {
    mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: 'Before the reanalysis.' });
    start();
    await flush();
    expect(reflectionInStore()).toBe('Before the reanalysis.');

    realtime?.({ status: 'enriched', reflection: null });

    expect(reflectionInStore()).toBeUndefined();
    expect(entries[0].analysis?.summary).toBe('A recap.');
    expect(storeWrites).toBe(2);
  });

  it('keeps the reflection when a payload leaves the column out', async () => {
    mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: 'Kept.' });
    start();
    await flush();
    realtime?.({ status: 'enriched' });
    expect(reflectionInStore()).toBe('Kept.');
    expect(storeWrites).toBe(1);
  });

  it('drops a seed read that a Realtime row overtook', async () => {
    let resolveSeed: (row: Row) => void = () => {};
    mockGetEntryStatus.mockReturnValue(new Promise((resolve) => (resolveSeed = resolve)));
    start();
    await flush();
    realtime?.({ status: 'enriched', reflection: 'Fresh.' });
    resolveSeed({ status: 'enriched', reflection: null });
    await flush();
    expect(reflectionInStore()).toBe('Fresh.');
  });

  it('picks up a reflection that landed before the subscription, from the seed read', async () => {
    mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: 'Already there.' });
    start();
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledWith(ENTRY);
    expect(reflectionInStore()).toBe('Already there.');
  });

  it('ignores a missing row', async () => {
    mockGetEntryStatus.mockResolvedValue(null);
    start();
    await flush();
    expect(storeWrites).toBe(0);
  });

  it('writes nothing once the session has moved on', async () => {
    start();
    await flush();
    sessionCurrent = false;
    realtime?.({ status: 'enriched', reflection: 'Another account.' });
    expect(storeWrites).toBe(0);
  });

  it('closes the channel on unsubscribe and ignores rows after it', async () => {
    const stop = start();
    await flush();
    stop();
    expect(channelUnsub).toHaveBeenCalledTimes(1);
    realtime?.({ status: 'enriched', reflection: 'Too late.' });
    expect(storeWrites).toBe(0);
  });

  it('closes a channel that opens after unsubscribe, and skips the seed read', async () => {
    const stop = start();
    stop();
    await flush();
    expect(channelUnsub).toHaveBeenCalledTimes(1);
    expect(mockGetEntryStatus).not.toHaveBeenCalled();
  });

  it('reports a failed subscription to Sentry', async () => {
    mockSubscribe.mockRejectedValue(new Error('offline'));
    start();
    await flush();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'reflectionWatcher', entryId: ENTRY },
    });
  });

  it('reports a failed seed read to Sentry and keeps listening', async () => {
    mockGetEntryStatus.mockRejectedValue(new Error('timeout'));
    start();
    await flush();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    realtime?.({ status: 'enriched', reflection: 'Still arrives.' });
    expect(reflectionInStore()).toBe('Still arrives.');
  });

  it('closes the channel at the deadline and ignores rows after it', async () => {
    start();
    await flush();
    jest.advanceTimersByTime(WINDOW_MS - 1);
    expect(channelUnsub).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(channelUnsub).toHaveBeenCalledTimes(1);
    realtime?.({ status: 'enriched', reflection: 'Too late.' });
    expect(storeWrites).toBe(0);
  });

  it('closes the channel only once when unsubscribed after the deadline', async () => {
    const stop = start();
    await flush();
    jest.advanceTimersByTime(WINDOW_MS);
    stop();
    expect(channelUnsub).toHaveBeenCalledTimes(1);
  });

  it('does not fire the deadline after an unsubscribe', async () => {
    const stop = start();
    await flush();
    stop();
    jest.advanceTimersByTime(WINDOW_MS);
    expect(channelUnsub).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('polls the row when the channel errors, until the deadline', async () => {
    start(Date.now() + 3 * POLL_MS);
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(1);

    channelError?.('CHANNEL_ERROR');
    channelError?.('TIMED_OUT');
    mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: 'Found by a poll.' });
    jest.advanceTimersByTime(POLL_MS);
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(2);
    expect(reflectionInStore()).toBe('Found by a poll.');

    jest.advanceTimersByTime(POLL_MS);
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(3);

    jest.advanceTimersByTime(POLL_MS);
    await flush();
    jest.advanceTimersByTime(5 * POLL_MS);
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(3);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops polling once Realtime delivers a row again', async () => {
    start();
    await flush();
    channelError?.('CLOSED');
    realtime?.({ status: 'enriched', reflection: 'Back online.' });
    jest.advanceTimersByTime(3 * POLL_MS);
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(1);
    expect(reflectionInStore()).toBe('Back online.');
  });

  it('skips a poll tick while the previous read is still out', async () => {
    start();
    await flush();
    channelError?.('CHANNEL_ERROR');
    let resolvePoll: (row: Row) => void = () => {};
    mockGetEntryStatus.mockReturnValue(new Promise((resolve) => (resolvePoll = resolve)));
    jest.advanceTimersByTime(POLL_MS);
    jest.advanceTimersByTime(POLL_MS);
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(2);
    resolvePoll({ status: 'enriched', reflection: 'Slow.' });
    await flush();
    jest.advanceTimersByTime(POLL_MS);
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(3);
  });

  it('reports a failed poll to Sentry and keeps polling', async () => {
    start();
    await flush();
    channelError?.('CHANNEL_ERROR');
    mockGetEntryStatus.mockRejectedValueOnce(new Error('offline'));
    jest.advanceTimersByTime(POLL_MS);
    await flush();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'reflectionPoll', entryId: ENTRY },
    });
    mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: 'Next tick.' });
    jest.advanceTimersByTime(POLL_MS);
    await flush();
    expect(reflectionInStore()).toBe('Next tick.');
  });

  it('stops everything when a poll finds the session has moved on', async () => {
    start();
    await flush();
    channelError?.('CHANNEL_ERROR');
    sessionCurrent = false;
    jest.advanceTimersByTime(POLL_MS);
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(1);
    expect(channelUnsub).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not start polling on a channel error once the session has moved on', async () => {
    start();
    await flush();
    sessionCurrent = false;
    channelError?.('CHANNEL_ERROR');
    expect(jest.getTimerCount()).toBe(1);
  });

  it('does not start polling on a channel error after the deadline', async () => {
    start();
    await flush();
    jest.advanceTimersByTime(WINDOW_MS);
    channelError?.('CLOSED');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('polls instead when the subscription itself fails', async () => {
    mockSubscribe.mockRejectedValue(new Error('offline'));
    mockGetEntryStatus.mockResolvedValue({ status: 'enriched', reflection: 'Polled.' });
    start();
    await flush();
    jest.advanceTimersByTime(POLL_MS);
    await flush();
    expect(reflectionInStore()).toBe('Polled.');
  });
});

afterEach(() => {
  jest.useRealTimers();
});
