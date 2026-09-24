/**
 * Drives the real Supabase pipeline watcher through a return to the foreground (GOO-541).
 * Only the edges are mocked: AppState, the two Supabase calls, and Sentry. The watcher's own
 * seed, poll, feed and reload logic runs for real, because the defect lives in that wiring and
 * pipelineWatcher.ts is outside the coverage gate.
 */
import * as Sentry from '@sentry/react-native';

import { createPipelineWatcher } from '../pipelineWatcher';
import type { PipelineWatcherDeps } from '../pipelineWatcher';
import type { PipelineStatusRecord } from '../journalStoreTypes';

let mockAppStateListener: ((state: string) => void) | null = null;
const mockAppStateRemove = jest.fn();
jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  return Object.create(native, {
    AppState: {
      value: {
        currentState: 'active',
        addEventListener: (_event: string, listener: (state: string) => void) => {
          mockAppStateListener = listener;
          return { remove: mockAppStateRemove };
        },
      },
    },
  });
});
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('firebase/firestore', () => ({ doc: jest.fn(), onSnapshot: jest.fn() }));
jest.mock('../../firebase/config', () => ({ db: {} }));
jest.mock('../../supabase/config', () => ({ USE_SUPABASE: true }));

type Row = { status: string; updated_at: string | null; analysis_error: string | null };
const mockGetEntryStatus = jest.fn<Promise<Row | null>, [string]>();
let mockRealtime: ((row: Row) => void) | null = null;
const mockChannelUnsub = jest.fn();
jest.mock('../../supabase/journal', () => ({
  getEntryStatus: (id: string) => mockGetEntryStatus(id),
  subscribeEntryStatus: async (_id: string, onChange: (row: Row) => void) => {
    mockRealtime = onChange;
    return mockChannelUnsub;
  },
}));

const ENTRY = 'entry-1';
const row = (status: string): Row => ({ status, updated_at: '2026-09-24T12:00:00.000Z', analysis_error: null });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

let sessionCurrent = true;
let state: { pipelineStatuses: Record<string, PipelineStatusRecord>; pipelineErrors: Record<string, string>; isLoading: boolean };
const reloadAll = jest.fn(async () => {});

function deps(): PipelineWatcherDeps {
  return {
    uid: 'user-1',
    entryId: ENTRY,
    session: { uid: 'user-1', isCurrent: () => sessionCurrent, write: (apply) => (apply(), true) },
    getSnapshotState: () => state,
    applySnapshotUpdate: (update) => {
      state = { ...state, ...update };
    },
    reloadAll,
    clearPipelineStatus: jest.fn(),
    setPipelineError: jest.fn(),
  };
}

const flush = () => jest.advanceTimersByTimeAsync(0);

/** Starts a watcher whose seed read reports `seedStatus`, and lets the seed land. */
async function start(seedStatus = 'analyzing') {
  mockGetEntryStatus.mockResolvedValueOnce(row(seedStatus));
  const unsubscribe = createPipelineWatcher(deps());
  await flush();
  return unsubscribe;
}

async function resume(nextStatus: string | null | Error) {
  if (nextStatus instanceof Error) mockGetEntryStatus.mockRejectedValueOnce(nextStatus);
  else mockGetEntryStatus.mockResolvedValueOnce(nextStatus === null ? null : row(nextStatus));
  mockAppStateListener?.('background');
  mockAppStateListener?.('active');
  await flush();
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockGetEntryStatus.mockReset();
  mockAppStateListener = null;
  mockRealtime = null;
  sessionCurrent = true;
  state = { pipelineStatuses: {}, pipelineErrors: {}, isLoading: false };
});

afterEach(() => jest.useRealTimers());

describe('Supabase pipeline watcher on a return to the foreground', () => {
  it('re-reads an entry that finished while the app was away, and reloads the journal once', async () => {
    await start('analyzing');
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('analyzing');

    await resume('enriched');

    expect(mockGetEntryStatus).toHaveBeenCalledTimes(2);
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('enriched');
    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('polls an entry still in flight on resume until Realtime delivers any row', async () => {
    await start('analyzing');
    await resume('detecting_persons');
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('detecting_persons');

    mockGetEntryStatus.mockResolvedValue(row('detecting_persons'));
    await jest.advanceTimersByTimeAsync(4_000);
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(3);

    mockRealtime?.(row('mapping'));
    await flush();
    await jest.advanceTimersByTimeAsync(12_000);
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(3);
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('mapping');
    expect(reloadAll).not.toHaveBeenCalled();
  });

  it('re-reads on every return to the foreground, not just the first', async () => {
    await start('analyzing');
    await resume('detecting_persons');
    mockRealtime?.(row('detecting_persons'));
    await flush();

    await resume('enriched');

    expect(mockGetEntryStatus).toHaveBeenCalledTimes(3);
    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('drops a re-read that a Realtime row overtook, and leaves polling off', async () => {
    await start('analyzing');
    const pending = deferred<Row | null>();
    mockGetEntryStatus.mockReturnValueOnce(pending.promise);
    mockAppStateListener?.('background');
    mockAppStateListener?.('active');

    mockRealtime?.(row('mapping'));
    pending.resolve(row('detecting_persons'));
    await flush();
    await jest.advanceTimersByTimeAsync(12_000);

    expect(state.pipelineStatuses[ENTRY]?.status).toBe('mapping');
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(2);
  });

  it('keeps an older seed read that lands after a resume re-read from rolling the card back', async () => {
    const seed = deferred<Row | null>();
    mockGetEntryStatus.mockReturnValueOnce(seed.promise);
    createPipelineWatcher(deps());
    await flush();

    await resume('enriched');
    seed.resolve(row('analyzing'));
    await flush();

    expect(state.pipelineStatuses[ENTRY]?.status).toBe('enriched');
    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('drops a resume re-read that a poll overtook', async () => {
    await start('analyzing');
    await resume('detecting_persons');
    const pending = deferred<Row | null>();
    mockGetEntryStatus.mockReturnValueOnce(pending.promise);
    mockAppStateListener?.('background');
    mockAppStateListener?.('active');

    mockGetEntryStatus.mockResolvedValueOnce(row('mapping'));
    await jest.advanceTimersByTimeAsync(4_000);
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('mapping');

    pending.resolve(row('detecting_persons'));
    await flush();
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('mapping');
  });

  it('drops a poll response that a resume re-read overtook', async () => {
    await start('analyzing');
    await resume('detecting_persons');
    const tick = deferred<Row | null>();
    mockGetEntryStatus.mockReturnValueOnce(tick.promise);
    await jest.advanceTimersByTimeAsync(4_000);

    await resume('enriched');
    tick.resolve(row('mapping'));
    await flush();

    expect(state.pipelineStatuses[ENTRY]?.status).toBe('enriched');
  });

  it('restarts the give-up budget whenever Realtime delivers, so resumes during slow stages never give up', async () => {
    const clearPipelineStatus = jest.fn();
    mockGetEntryStatus.mockResolvedValueOnce(row('analyzing'));
    createPipelineWatcher({ ...deps(), clearPipelineStatus });
    await flush();

    // Nine resumes, each polling a slow stage for 80 s (20 polls) before Realtime shows the
    // channel is alive: 180 polls in total, past POLL_MAX (150), and none of it a dead channel.
    for (let i = 0; i < 9; i += 1) {
      await resume('analyzing');
      mockGetEntryStatus.mockResolvedValue(row('analyzing'));
      await jest.advanceTimersByTimeAsync(80_000);
      mockRealtime?.(row('analyzing'));
      await flush();
    }

    expect(clearPipelineStatus).not.toHaveBeenCalled();
  });

  it('applies a terminal status once, so a late Realtime row cannot reload the journal again', async () => {
    await start('analyzing');
    await resume('enriched');
    expect(reloadAll).toHaveBeenCalledTimes(1);

    mockRealtime?.(row('enriched'));
    await flush();

    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('still applies a different terminal status after one was applied', async () => {
    await start('analyzing');
    await resume('failed');
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('failed');

    mockRealtime?.(row('enriched'));
    await flush();

    expect(state.pipelineStatuses[ENTRY]?.status).toBe('enriched');
    expect(reloadAll).toHaveBeenCalledTimes(2);
  });

  it('makes no request for a watcher that is already done', async () => {
    await start('enriched');
    expect(reloadAll).toHaveBeenCalledTimes(1);

    await resume('enriched');

    expect(mockGetEntryStatus).toHaveBeenCalledTimes(1);
    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('makes no request once the session has changed', async () => {
    await start('analyzing');
    sessionCurrent = false;

    await resume('enriched');

    expect(mockGetEntryStatus).toHaveBeenCalledTimes(1);
  });

  it('makes no request when the app did not leave the foreground', async () => {
    await start('analyzing');
    mockAppStateListener?.('active');
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(1);
  });

  it('runs one re-read at a time across quick foreground round trips', async () => {
    await start('analyzing');
    const pending = deferred<Row | null>();
    mockGetEntryStatus.mockReturnValueOnce(pending.promise);

    mockAppStateListener?.('background');
    mockAppStateListener?.('active');
    mockAppStateListener?.('background');
    mockAppStateListener?.('active');
    await flush();
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(2);

    pending.resolve(row('enriched'));
    await flush();
    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('stops watching an entry the re-read no longer finds', async () => {
    await start('analyzing');
    await resume(null);
    await resume('enriched');
    expect(mockGetEntryStatus).toHaveBeenCalledTimes(2);
    expect(reloadAll).not.toHaveBeenCalled();
  });

  it('reports a failed re-read and falls back to polling', async () => {
    await start('analyzing');
    const boom = new Error('offline');
    await resume(boom);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      boom,
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'pipelineResume', entryId: ENTRY }) }),
    );

    mockGetEntryStatus.mockResolvedValueOnce(row('enriched'));
    await jest.advanceTimersByTimeAsync(4_000);
    expect(reloadAll).toHaveBeenCalledTimes(1);
  });

  it('drops a re-read that lands after unsubscribe, and removes its AppState listener', async () => {
    const unsubscribe = await start('analyzing');
    const pending = deferred<Row | null>();
    mockGetEntryStatus.mockReturnValueOnce(pending.promise);
    mockAppStateListener?.('background');
    mockAppStateListener?.('active');

    unsubscribe();
    pending.resolve(row('enriched'));
    await flush();

    expect(mockAppStateRemove).toHaveBeenCalledTimes(1);
    expect(mockChannelUnsub).toHaveBeenCalledTimes(1);
    expect(state.pipelineStatuses[ENTRY]?.status).toBe('analyzing');
    expect(reloadAll).not.toHaveBeenCalled();
  });
});
