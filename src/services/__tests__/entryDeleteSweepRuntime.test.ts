/** The launch sweep wired to the store, Supabase and Sentry (GOO-1040). */
import type { StampedEntry } from '../entryDeleteSweep';

const mockLoadStamped = jest.fn<Promise<StampedEntry[]>, [string]>();
const mockCancel = jest.fn(async (_id: string, _uid: string, _stamp?: string | null) => ({ outcome: 'cancelled' }));
const mockBreadcrumb = jest.fn();
const mockCapture = jest.fn();
const mockStored = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStored.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStored.set(key, value);
    },
  },
}));
jest.mock('@sentry/react-native', () => ({
  addBreadcrumb: (...a: unknown[]) => mockBreadcrumb(...a),
  captureException: (...a: unknown[]) => mockCapture(...a),
}));
jest.mock('../../supabase/journal', () => ({
  loadStampedEntries: (uid: string) => mockLoadStamped(uid),
  cancelEntryDelete: (id: string, uid: string, stamp?: string | null) => mockCancel(id, uid, stamp),
}));

let runtime: typeof import('../entryDeleteSweepRuntime');
let owed: typeof import('../entryDeleteOwedCancels');
let inFlight: typeof import('../entryDeleteInFlight');
beforeEach(() => {
  jest.clearAllMocks();
  mockStored.clear();
  jest.isolateModules(() => {
    runtime = require('../entryDeleteSweepRuntime');
    owed = require('../entryDeleteOwedCancels');
    inFlight = require('../entryDeleteInFlight');
  });
});

const OLD = new Date(Date.now() - 60 * 60_000);
const KEPT = {
  kind: 'kept',
  answer: { entryId: 'e1', outcome: 'kept', refusal: null, artifacts: [] },
  recordingRemoved: false,
  stamp: 's-kept',
};

type Hooks = import('../entryDeleteSweepRuntime').EntryDeleteSweepHooks;
function hooks(over: Partial<Record<keyof Hooks, unknown>> = {}): Hooks & { deleteEntry: jest.Mock; reload: jest.Mock } {
  return {
    uid: 'u1',
    epoch: 1,
    isCurrent: jest.fn(() => true),
    deleteEntry: jest.fn(async () => KEPT),
    reload: jest.fn(),
    ...over,
  } as unknown as Hooks & { deleteEntry: jest.Mock; reload: jest.Mock };
}

describe('startEntryDeleteSweep', () => {
  it('re-runs the delete as a stamped retry for the account, then cancels a kept one and reloads', async () => {
    mockLoadStamped.mockResolvedValue([
      { id: 'e1', status: 'received', deletingAt: OLD, entryKeys: { clientSubmitKey: 'k', audioObjectKey: null } },
    ]);
    const h = hooks();
    await expect(runtime.startEntryDeleteSweep(h)).resolves.toBe('ran');
    expect(mockLoadStamped).toHaveBeenCalledWith('u1');
    expect(h.deleteEntry).toHaveBeenCalledWith('e1', {
      liveStatus: 'received',
      expectedUid: 'u1',
      collectionWithdrawn: false,
      deleteStamped: true,
      entryKeys: { clientSubmitKey: 'k', audioObjectKey: null },
    });
    // Under the re-run's own stamp token (GOO-1050).
    expect(mockCancel).toHaveBeenCalledWith('e1', 'u1', 's-kept');
    // With the entry, so one held outside the feed is re-read too (GOO-1053).
    expect(h.reload).toHaveBeenCalledWith(['e1']);
    expect(owed.owedEntryDeleteCancels('u1')).toEqual([]);
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'entryDelete', data: { outcome: 'cancelled', entryId: 'e1' } }),
    );
  });

  it('sends a cancel an earlier launch owed before it sweeps', async () => {
    mockStored.set(owed.OWED_CANCELS_KEY, JSON.stringify({ u1: ['e0'] }));
    mockLoadStamped.mockResolvedValue([]);
    const h = hooks();
    await runtime.startEntryDeleteSweep(h);
    expect(mockCancel).toHaveBeenCalledWith('e0', 'u1', null);
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.reload).toHaveBeenCalledWith(['e0']);
  });

  it('reloads nothing when no cancel went through, and reports what failed', async () => {
    mockLoadStamped.mockResolvedValue([{ id: 'e1', status: 'failed', deletingAt: OLD }]);
    const failure = new Error('offline');
    mockCancel.mockRejectedValueOnce(failure);
    const h = hooks();
    await runtime.startEntryDeleteSweep(h);
    expect(h.reload).not.toHaveBeenCalled();
    expect(mockCapture).toHaveBeenCalledWith(failure, { tags: { flow: 'entryDeleteSweep' } });
    expect(owed.owedEntryDeleteCancels('u1')).toEqual(['e1']);
  });

  it('does not reload for an account no longer current', async () => {
    mockLoadStamped.mockResolvedValue([{ id: 'e1', status: 'failed', deletingAt: OLD }]);
    let current = true;
    const h = hooks({
      isCurrent: jest.fn(() => current),
      deleteEntry: jest.fn(async () => KEPT),
    });
    mockCancel.mockImplementationOnce(async () => {
      current = false;
      return { outcome: 'cancelled' };
    });
    await runtime.startEntryDeleteSweep(h);
    expect(mockCancel).toHaveBeenCalled();
    expect(h.reload).not.toHaveBeenCalled();
  });

  it('waits while a delete of the account runs on this phone, and skips that entry', async () => {
    let finish: (v: string) => void = () => {};
    void inFlight.joinEntryDelete('u1', 'e1', () => new Promise<string>((resolve) => (finish = resolve)));
    const h = hooks();
    await expect(runtime.startEntryDeleteSweep(h)).resolves.toBe('skipped');
    expect(mockLoadStamped).not.toHaveBeenCalled();
    finish('done');
  });
});
