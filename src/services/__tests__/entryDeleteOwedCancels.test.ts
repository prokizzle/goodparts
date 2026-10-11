// The owed cancels persist across a relaunch (GOO-1040): an in-memory AsyncStorage stands in.
const mockStored = new Map<string, string>();
const mockGetItem = jest.fn(async (key: string) => mockStored.get(key) ?? null);
const mockSetItem = jest.fn(async (key: string, value: string) => {
  mockStored.set(key, value);
});
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItem(key),
    setItem: (key: string, value: string) => mockSetItem(key, value),
  },
}));
const mockCapture = jest.fn();
jest.mock('@sentry/react-native', () => ({ captureException: (...a: unknown[]) => mockCapture(...a) }));

const KEY = 'goodparts.entryDeleteOwedCancels.v1';

// Module state: each test starts from a fresh copy of both modules.
let api: typeof import('../entryDeleteOwedCancels');
let inFlight: typeof import('../entryDeleteInFlight');
function freshModules(): void {
  jest.isolateModules(() => {
    api = require('../entryDeleteOwedCancels');
    inFlight = require('../entryDeleteInFlight');
  });
}
beforeEach(async () => {
  mockStored.clear();
  jest.clearAllMocks();
  freshModules();
  await api.hydrateOwedEntryDeleteCancels();
  await api.owedEntryDeleteCancelsWritten();
  jest.clearAllMocks();
});

describe('owed cancels across a relaunch (GOO-1040)', () => {
  it('writes each change, per account, and reads it back on the next launch', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u2', 'entry-2');
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}')).toEqual({ u1: ['entry-1'], u2: ['entry-2'] });

    freshModules();
    expect(api.owedEntryDeleteCancels('u1')).toEqual([]);
    await api.hydrateOwedEntryDeleteCancels();
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
    expect(api.owedEntryDeleteCancels('u2')).toEqual(['entry-2']);
  });

  it('keeps what memory already owes when the stored list arrives', async () => {
    mockStored.set(KEY, JSON.stringify({ u1: ['entry-1'] }));
    freshModules();
    api.oweEntryDeleteCancel('u1', 'entry-2');
    await api.hydrateOwedEntryDeleteCancels();
    expect(api.owedEntryDeleteCancels('u1').sort()).toEqual(['entry-1', 'entry-2']);
  });

  // A delete that starts while a launch's first flush is still reading the store waits for that
  // flush's cancel, as it does once the store has been read.
  it('lets a delete wait for a cancel a flush sends once the launch has read the store', async () => {
    mockStored.set(KEY, JSON.stringify({ u1: ['entry-1'] }));
    freshModules();
    let answer: () => void = () => {};
    const flushing = api.flushOwedEntryDeleteCancels('u1', () => new Promise<void>((resolve) => (answer = resolve)), jest.fn());
    let settled = false;
    const waiting = api.settleEntryDeleteCancel('u1', 'entry-1').then(() => (settled = true));
    await new Promise(process.nextTick);
    expect(settled).toBe(false);
    answer();
    await Promise.all([waiting, flushing]);
    expect(settled).toBe(true);
  });

  // Review: a change made before the launch's read is replayed onto the stored list, not undone by
  // it; a union alone brought back a cancel a new delete had taken over.
  it('keeps a cancel forgotten before the read forgotten', async () => {
    mockStored.set(KEY, JSON.stringify({ u1: ['entry-1', 'entry-2'] }));
    freshModules();
    api.forgetOwedEntryDeleteCancel('u1', 'entry-1');
    await api.hydrateOwedEntryDeleteCancels();
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-2']);
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}')).toEqual({ u1: ['entry-2'] });
  });

  it('moves stored cancels too when a merge re-owned them before the read', async () => {
    mockStored.set(KEY, JSON.stringify({ 'anon-a': ['entry-1'], 'perm-b': ['entry-3'] }));
    freshModules();
    api.reownOwedEntryDeleteCancels({ from: 'anon-a', to: 'perm-b' });
    await api.hydrateOwedEntryDeleteCancels();
    expect(api.owedEntryDeleteCancels('anon-a')).toEqual([]);
    expect(api.owedEntryDeleteCancels('perm-b').sort()).toEqual(['entry-1', 'entry-3']);
  });

  it('a delete waiting on a cancel starts the launch’s read itself', async () => {
    mockStored.set(KEY, JSON.stringify({ u1: ['entry-1'] }));
    freshModules();
    await api.settleEntryDeleteCancel('u1', 'entry-1');
    expect(mockGetItem).toHaveBeenCalledTimes(1);
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('reads the store once, however often it is asked', async () => {
    freshModules();
    await Promise.all([api.hydrateOwedEntryDeleteCancels(), api.hydrateOwedEntryDeleteCancels()]);
    expect(mockGetItem).toHaveBeenCalledTimes(1);
  });

  it('a flush reads the store first, so a cancel owed before a relaunch is sent', async () => {
    mockStored.set(KEY, JSON.stringify({ u1: ['entry-1'] }));
    freshModules();
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await expect(api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn())).resolves.toEqual(['entry-1']);
    expect(cancel).toHaveBeenCalledWith('entry-1', null);
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}')).toEqual({});
  });

  it.each([
    ['not JSON', '{oops'],
    ['not an object', '["entry-1"]'],
  ])('reads a stored value that is %s as nothing owed, and reports it', async (_label, raw) => {
    mockStored.set(KEY, raw);
    freshModules();
    await api.hydrateOwedEntryDeleteCancels();
    expect(api.owedEntryDeleteCancels('u1')).toEqual([]);
    expect(mockCapture).toHaveBeenCalled();
  });

  it('keeps only string entry ids from a stored account list', async () => {
    mockStored.set(KEY, JSON.stringify({ u1: ['entry-1', 7, null], u2: 'entry-2', u3: [] }));
    freshModules();
    await api.hydrateOwedEntryDeleteCancels();
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
    expect(api.owedEntryDeleteCancels('u2')).toEqual([]);
  });

  // A write from memory alone would drop what the unread store holds (as recordingMergedOwners).
  it('reports a read that fails, and then writes nothing over the store it could not read', async () => {
    mockStored.set(KEY, JSON.stringify({ u2: ['entry-9'] }));
    freshModules();
    mockGetItem.mockRejectedValueOnce(new Error('disk'));
    await api.hydrateOwedEntryDeleteCancels();
    api.oweEntryDeleteCancel('u1', 'entry-1');
    await api.owedEntryDeleteCancelsWritten();
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockSetItem).not.toHaveBeenCalled();
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('reports a write that fails, and keeps memory as it is', async () => {
    mockSetItem.mockRejectedValueOnce(new Error('disk'));
    api.oweEntryDeleteCancel('u1', 'entry-1');
    await api.owedEntryDeleteCancelsWritten();
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('writes nothing before the store has been read', async () => {
    freshModules();
    api.oweEntryDeleteCancel('u1', 'entry-1');
    await api.owedEntryDeleteCancelsWritten();
    expect(mockSetItem).not.toHaveBeenCalled();
    await api.hydrateOwedEntryDeleteCancels();
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}')).toEqual({ u1: ['entry-1'] });
  });
});

// GOO-1050: a cancel is owed under the stamp token of the attempt that owes it, so it clears only a
// stamp that attempt's begin set. A cancel owed with no token (an earlier build's) clears any.
describe('owed cancels carry their stamp token (GOO-1050)', () => {
  it('sends each owed cancel under its own token, and none under none', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    api.oweEntryDeleteCancel('u1', 'entry-2');
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([
      ['entry-1', 's-1'],
      ['entry-2', null],
    ]);
  });

  // Review: a later attempt whose begin never reached the server owes its own token too, and only
  // the earlier one still owns the stamp. Every token is sent; a superseded one changes nothing.
  it('keeps every token owed for one entry and sends each, until a begin takes the entry over', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-2');
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-2');
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}')).toEqual({
      u1: [
        { entryId: 'entry-1', stamp: 's-1' },
        { entryId: 'entry-1', stamp: 's-2' },
      ],
    });
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([
      ['entry-1', 's-1'],
      ['entry-1', 's-2'],
    ]);
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-2');
    api.forgetOwedEntryDeleteCancel('u1', 'entry-1');
    expect(api.owedEntryDeleteCancels('u1')).toEqual([]);
  });

  it('owes again only the token whose cancel failed', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-2');
    const failing = jest.fn(async (_id: string, stamp: string | null) =>
      stamp === 's-1' ? Promise.reject(new Error('offline')) : { outcome: 'cancelled' },
    );
    await api.flushOwedEntryDeleteCancels('u1', failing, jest.fn());
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([['entry-1', 's-1']]);
  });

  it('writes the token beside its entry and reads it back, and reads an earlier build’s ids as tokenless', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    api.oweEntryDeleteCancel('u1', 'entry-2');
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}')).toEqual({ u1: [{ entryId: 'entry-1', stamp: 's-1' }, 'entry-2'] });

    mockStored.set(KEY, JSON.stringify({ u1: [{ entryId: 'entry-1', stamp: 's-1' }, 'entry-2', { entryId: 7 }, { stamp: 's' }, { entryId: 'entry-3', stamp: 5 }] }));
    freshModules();
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([
      ['entry-1', 's-1'],
      ['entry-2', null],
    ]);
  });

  it('owes a failed cancel again under its token', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    await api.flushOwedEntryDeleteCancels('u1', jest.fn(async () => Promise.reject(new Error('offline'))), jest.fn());
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([['entry-1', 's-1']]);
  });

  it('moves the tokens with a merge’s re-own', async () => {
    api.oweEntryDeleteCancel('anon-a', 'entry-1', 's-1');
    api.reownOwedEntryDeleteCancels({ from: 'anon-a', to: 'perm-b' });
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('perm-b', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([['entry-1', 's-1']]);
  });
});

describe('owed entry delete cancels (GOO-1040)', () => {
  it('starts empty, and keeps each account’s cancels apart', () => {
    expect(api.owedEntryDeleteCancels('u1')).toEqual([]);
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u2', 'entry-2');
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
    expect(api.owedEntryDeleteCancels('u2')).toEqual(['entry-2']);
  });

  it('moves an anonymous account’s owed cancels to the account its journal merged into', () => {
    api.oweEntryDeleteCancel('anon-a', 'entry-1');
    api.oweEntryDeleteCancel('anon-a', 'entry-2');
    api.oweEntryDeleteCancel('perm-b', 'entry-2');
    api.oweEntryDeleteCancel('perm-b', 'entry-3');
    api.reownOwedEntryDeleteCancels({ from: 'anon-a', to: 'perm-b' });
    expect(api.owedEntryDeleteCancels('anon-a')).toEqual([]);
    expect(api.owedEntryDeleteCancels('perm-b').sort()).toEqual(['entry-1', 'entry-2', 'entry-3']);
  });

  it('changes nothing when the merged account owes no cancel', () => {
    api.oweEntryDeleteCancel('perm-b', 'entry-3');
    api.reownOwedEntryDeleteCancels({ from: 'anon-a', to: 'perm-b' });
    expect(api.owedEntryDeleteCancels('perm-b')).toEqual(['entry-3']);
    expect(api.owedEntryDeleteCancels('anon-a')).toEqual([]);
  });

  it('forgets one a new delete of the same entry takes over, and nothing else', () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u1', 'entry-2');
    api.forgetOwedEntryDeleteCancel('u1', 'entry-1');
    api.forgetOwedEntryDeleteCancel('u9', 'entry-1');
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-2']);
    api.forgetOwedEntryDeleteCancel('u1', 'entry-2');
    expect(api.owedEntryDeleteCancels('u1')).toEqual([]);
  });

  it('sends each owed cancel once its account is current, and only that account’s', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-1');
    api.oweEntryDeleteCancel('u2', 'entry-2');
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel).toHaveBeenCalledTimes(1);
    // The token it was owed under travels with it (GOO-1050).
    expect(cancel).toHaveBeenCalledWith('entry-1', 's-1');
    expect(api.owedEntryDeleteCancels('u1')).toEqual([]);
    expect(api.owedEntryDeleteCancels('u2')).toEqual(['entry-2']);
  });

  it('owes a cancel that fails again, and reports it', async () => {
    const failure = new Error('offline');
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u1', 'entry-2');
    const cancel = jest.fn(async (id: string) => (id === 'entry-1' ? Promise.reject(failure) : { outcome: 'cancelled' }));
    const reportError = jest.fn();
    await api.flushOwedEntryDeleteCancels('u1', cancel, reportError);
    expect(reportError).toHaveBeenCalledWith(failure);
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  // GOO-1040 (e): a cancel that names the account it was owed to, sent after a switch, is refused
  // as session_mismatch. That is the expected answer, not a fault: owed again, durably, for its own
  // account, and no Sentry report. Other refusals keep theirs.
  it('owes a cancel refused as session_mismatch again, durably, and does not report it', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u1', 'entry-2');
    const reportError = jest.fn();
    const other = new Error('offline');
    const cancel = jest.fn(async (id: string) =>
      Promise.reject(id === 'entry-1' ? new Error('session_mismatch [code=28000]') : other),
    );
    await expect(api.flushOwedEntryDeleteCancels('u1', cancel, reportError)).resolves.toEqual([]);
    expect(api.owedEntryDeleteCancels('u1').sort()).toEqual(['entry-1', 'entry-2']);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(other);
    await api.owedEntryDeleteCancelsWritten();
    expect(JSON.parse(mockStored.get(KEY) ?? '{}').u1.sort()).toEqual(['entry-1', 'entry-2']);
  });

  it('sends nothing when nothing is owed', async () => {
    const cancel = jest.fn();
    await expect(api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn())).resolves.toEqual([]);
    expect(cancel).not.toHaveBeenCalled();
  });

  // GOO-1053: the ids, so the store can re-read an entry it holds outside the feed.
  it('answers the entries whose cancel went through', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    const failing = jest.fn(async () => Promise.reject(new Error('offline')));
    await expect(api.flushOwedEntryDeleteCancels('u1', failing, jest.fn())).resolves.toEqual([]);
    api.oweEntryDeleteCancel('u1', 'entry-2');
    const cancel = jest.fn(async (id: string) => (id === 'entry-1' ? Promise.reject(new Error('offline')) : {}));
    await expect(api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn())).resolves.toEqual(['entry-2']);
  });

  it('answers an entry once, however many of its stamps were cancelled', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-a');
    api.oweEntryDeleteCancel('u1', 'entry-1', 's-b');
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await expect(api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn())).resolves.toEqual(['entry-1']);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('skips an entry a new delete took over after the flush started', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    api.oweEntryDeleteCancel('u1', 'entry-2');
    const cancel = jest.fn(async (id: string) => {
      // While entry-1's cancel is out, the user deletes entry-2 again.
      if (id === 'entry-1') api.forgetOwedEntryDeleteCancel('u1', 'entry-2');
      return { outcome: 'cancelled' };
    });
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('entry-1', null);
  });

  it('never cancels the stamp of a delete that is running, and keeps it owed', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    let finish: (v: string) => void = () => {};
    void inFlight.joinEntryDelete('u1', 'entry-1', () => new Promise<string>((resolve) => (finish = resolve)));
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel).not.toHaveBeenCalled();
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
    finish('done');
  });

  // GOO-1040 review: a new delete takes the cancel over only once its begin answers 'begun'. One
  // refused by its plan or begin sends nothing, so the failed cancel stays owed while it runs.
  it('owes a failed cancel again even when a new delete of the entry has started meanwhile', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    let finish: (v: string) => void = () => {};
    const cancel = jest.fn(async () => {
      void inFlight.joinEntryDelete('u1', 'entry-1', () => new Promise<string>((resolve) => (finish = resolve)));
      throw new Error('offline');
    });
    await api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(api.owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
    finish('done');
  });

  it('lets a new delete wait for a cancel already on its way for the same entry', async () => {
    api.oweEntryDeleteCancel('u1', 'entry-1');
    let answer: () => void = () => {};
    const cancel = jest.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const flushing = api.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    let settled = false;
    const waiting = api.settleEntryDeleteCancel('u1', 'entry-1').then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    answer();
    await waiting;
    await flushing;
    expect(settled).toBe(true);
    // Nothing on its way: settles at once, a failed cancel included.
    await expect(api.settleEntryDeleteCancel('u1', 'entry-1')).resolves.toBeUndefined();
    api.oweEntryDeleteCancel('u1', 'entry-2');
    let refuse: (e: unknown) => void = () => {};
    const failing = api.flushOwedEntryDeleteCancels('u1', () => new Promise((_r, reject) => (refuse = reject)), jest.fn());
    const waitingOnFailure = api.settleEntryDeleteCancel('u1', 'entry-2');
    refuse(new Error('offline'));
    await expect(waitingOnFailure).resolves.toBeUndefined();
    await failing;
  });
});
