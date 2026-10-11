/**
 * The launch sweep for stamps left behind (GOO-1040): re-run the delete once, cancel only if that
 * kept the entry or failed, sequentially, never on an entry a delete on this phone is running, and
 * never for an account that is no longer current.
 */
import type { EntryDeleteResult } from '../entryDeleteFlow';
import type { EntryDeleteSweepDeps, StampedEntry } from '../entryDeleteSweep';

let api: typeof import('../entryDeleteSweep');
beforeEach(() => {
  jest.isolateModules(() => {
    api = require('../entryDeleteSweep');
  });
});

const NOW = Date.UTC(2026, 9, 9, 12, 0, 0);
const MIN = 60_000;
const DELETED: EntryDeleteResult = {
  kind: 'deleted',
  answer: { entryId: 'e', outcome: 'deleted', refusal: null, artifacts: [] },
  localKept: 0,
};
const KEPT: EntryDeleteResult = {
  kind: 'kept',
  answer: { entryId: 'e', outcome: 'kept', refusal: null, artifacts: [] },
  recordingRemoved: false,
  stamp: 's-kept',
};

function stamped(id: string, minutesAgo: number, over: Partial<StampedEntry> = {}): StampedEntry {
  return { id, status: 'failed', deletingAt: new Date(NOW - minutesAgo * MIN), ...over };
}

function deps(over: Partial<EntryDeleteSweepDeps> = {}): EntryDeleteSweepDeps & { order: string[] } {
  const order: string[] = [];
  return {
    order,
    loadStamped: jest.fn(async () => [stamped('a', 60)]),
    isCurrent: jest.fn(() => true),
    isInFlight: jest.fn(() => false),
    now: () => NOW,
    redelete: jest.fn(async (entry: StampedEntry) => {
      order.push(`redelete:${entry.id}`);
      return DELETED;
    }),
    oweCancel: jest.fn((entryId: string, _stamp: string | null) => {
      order.push(`owe:${entryId}`);
    }),
    sendOwedCancels: jest.fn(async () => {
      order.push('send');
    }),
    breadcrumb: jest.fn(),
    reportError: jest.fn(),
    ...over,
  };
}

describe('isSweepDue', () => {
  it('waits out the grace and the clock-skew allowance, measured against the server stamp', () => {
    const grace = api.ENTRY_DELETE_SWEEP_GRACE_MS + api.ENTRY_DELETE_SWEEP_SKEW_ALLOWANCE_MS;
    expect(api.ENTRY_DELETE_SWEEP_GRACE_MS).toBe(10 * MIN);
    expect(api.isSweepDue({ deletingAt: new Date(NOW - grace) }, NOW)).toBe(true);
    expect(api.isSweepDue({ deletingAt: new Date(NOW - grace + 1) }, NOW)).toBe(false);
  });

  it('never sweeps a stamp that reads as in the future (a slow device clock): it waits', () => {
    expect(api.isSweepDue({ deletingAt: new Date(NOW + 30 * MIN) }, NOW)).toBe(false);
  });

  // GOO-1052: deleting_at keeps the first begin (the backstop counts from it), so a delete begun
  // again on an old stamp would already read as past the grace.
  it('counts the grace from the latest begin when the stamp was begun again since', () => {
    const grace = api.ENTRY_DELETE_SWEEP_GRACE_MS + api.ENTRY_DELETE_SWEEP_SKEW_ALLOWANCE_MS;
    const old = new Date(NOW - 2 * 24 * 60 * MIN);
    expect(api.isSweepDue({ deletingAt: old, lastBegunAt: new Date(NOW - grace + 1) }, NOW)).toBe(false);
    expect(api.isSweepDue({ deletingAt: old, lastBegunAt: new Date(NOW - grace) }, NOW)).toBe(true);
  });

  it('counts from the stamp when the latest begin reads as earlier (a stamp from before the record)', () => {
    expect(api.isSweepDue({ deletingAt: new Date(NOW - 3 * MIN), lastBegunAt: new Date(NOW - 90 * MIN) }, NOW)).toBe(false);
  });
});

describe('sweepStampedEntries', () => {
  it('re-runs the delete once for an old stamp and cancels nothing when it is deleted', async () => {
    const d = deps();
    await api.sweepStampedEntries(d);
    expect(d.redelete).toHaveBeenCalledTimes(1);
    expect(d.oweCancel).not.toHaveBeenCalled();
    expect(d.breadcrumb).toHaveBeenCalledWith('deleted', 'a');
  });

  it('leaves a stamp younger than the grace alone', async () => {
    const d = deps({ loadStamped: jest.fn(async () => [stamped('a', 3)]) });
    await api.sweepStampedEntries(d);
    expect(d.redelete).not.toHaveBeenCalled();
  });

  // GOO-1050: under the re-run's own stamp token, so it never clears a stamp another phone's begin
  // took over since.
  it('cancels a stamp whose re-run was kept, under the re-run’s token, so the entry shows with Delete offered', async () => {
    const d = deps({ redelete: jest.fn(async () => KEPT) });
    await api.sweepStampedEntries(d);
    expect(d.oweCancel).toHaveBeenCalledWith('a', 's-kept');
    expect(d.sendOwedCancels).toHaveBeenCalledTimes(1);
    expect(d.breadcrumb).toHaveBeenCalledWith('cancelled', 'a');
  });

  it('cancels a kept re-run that carries no token with none', async () => {
    const { stamp: _none, ...untokened } = KEPT as Extract<EntryDeleteResult, { kind: 'kept' }>;
    const d = deps({ redelete: jest.fn(async () => untokened) });
    await api.sweepStampedEntries(d);
    expect(d.oweCancel).toHaveBeenCalledWith('a', null);
  });

  // GOO-1050: begin refused, so no token of this phone owns the stamp. It is cancelled with none: a
  // begin refusal is a blocker delete_entry re-checks, so any delete still under way elsewhere would
  // be refused by it too.
  it('cancels a stamp whose re-run begin refused, with no token', async () => {
    const d = deps({
      redelete: jest.fn(async () => ({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false }) as EntryDeleteResult),
    });
    await api.sweepStampedEntries(d);
    expect(d.oweCancel).toHaveBeenCalledWith('a', null);
  });

  // Review: at launch the pending-take cards may not be in yet, so this phone's plan can refuse for
  // a take it cannot yet name. That is not the user's delete failing: the stamp is left for a later
  // sweep, never cancelled.
  it.each(['queue_owes_submit', 'queue_owes_action', 'queue_owes_consent', 'queue_unreadable', 'entry_running'])(
    'leaves the stamp for a later sweep when this phone’s plan refused (%s)',
    async (refusal) => {
      const d = deps({
        redelete: jest.fn(async () => ({ kind: 'refused', refusal, recordingRemoved: false }) as EntryDeleteResult),
      });
      await expect(api.sweepStampedEntries(d)).resolves.toBe('deferred');
      expect(d.oweCancel).not.toHaveBeenCalled();
      expect(d.breadcrumb).toHaveBeenCalledWith('deferred', 'a');
    },
  );

  // GOO-1050 review (PR #978): a re-run throws when its begin failed, after the flow has cancelled
  // (or owes the cancel) under the re-run's token, or before it began at all. A cancel with no token
  // owed here could be flushed after another phone's begin took the stamp over, and clear its stamp.
  it('owes no cancel when the re-run threw, and reports it', async () => {
    const failure = new Error('offline');
    const d = deps({ redelete: jest.fn(async () => Promise.reject(failure)) });
    await api.sweepStampedEntries(d);
    expect(d.reportError).toHaveBeenCalledWith(failure);
    expect(d.oweCancel).not.toHaveBeenCalled();
    expect(d.sendOwedCancels).not.toHaveBeenCalled();
    expect(d.breadcrumb).toHaveBeenCalledWith('threw', 'a');
  });

  it.each([
    ['a refusal whose stamp the flow cleared', { kind: 'refused', refusal: 'x', recordingRemoved: false, stampCleared: true }],
    ['a removal that failed (the flow cancelled)', { kind: 'not_started' }],
    ['an unconfirmed delete (the flow cancelled)', { kind: 'unknown' }],
  ] as const)('sends no second cancel after %s', async (_label, result) => {
    const d = deps({ redelete: jest.fn(async () => result as EntryDeleteResult) });
    await api.sweepStampedEntries(d);
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  it('stops at once when the delete RPCs are missing', async () => {
    const d = deps({
      loadStamped: jest.fn(async () => [stamped('a', 60), stamped('b', 60)]),
      redelete: jest.fn(async () => ({ kind: 'unavailable' }) as EntryDeleteResult),
    });
    await api.sweepStampedEntries(d);
    expect(d.redelete).toHaveBeenCalledTimes(1);
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  it('runs entries one after another, oldest first', async () => {
    let running = 0;
    let overlapped = false;
    const d = deps({
      loadStamped: jest.fn(async () => [stamped('young', 20), stamped('old', 90)]),
    });
    const order: string[] = [];
    d.redelete = jest.fn(async (entry: StampedEntry) => {
      running += 1;
      if (running > 1) overlapped = true;
      order.push(entry.id);
      await Promise.resolve();
      running -= 1;
      return KEPT;
    });
    await api.sweepStampedEntries(d);
    expect(order).toEqual(['old', 'young']);
    expect(overlapped).toBe(false);
  });

  it('skips an entry a delete on this phone is running', async () => {
    const d = deps({ isInFlight: jest.fn((id: string) => id === 'a') });
    await api.sweepStampedEntries(d);
    expect(d.redelete).not.toHaveBeenCalled();
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  it('stops before an entry once the account is no longer current', async () => {
    const d = deps({ isCurrent: jest.fn(() => false) });
    await api.sweepStampedEntries(d);
    expect(d.redelete).not.toHaveBeenCalled();
  });

  it('owes the cancel but does not send it when the account changed during the re-run', async () => {
    let current = true;
    const d = deps({
      isCurrent: jest.fn(() => current),
      redelete: jest.fn(async () => {
        current = false;
        return KEPT;
      }),
    });
    await api.sweepStampedEntries(d);
    expect(d.oweCancel).toHaveBeenCalledWith('a', 's-kept');
    expect(d.sendOwedCancels).not.toHaveBeenCalled();
  });

  // GOO-1052: a kept delete the user began again keeps its old deleting_at; its latest begin is fresh.
  it('leaves an old stamp the user began again within the grace alone', async () => {
    const d = deps({ loadStamped: jest.fn(async () => [stamped('a', 2 * 24 * 60, { lastBegunAt: new Date(NOW - 3 * MIN) })]) });
    await api.sweepStampedEntries(d);
    expect(d.redelete).not.toHaveBeenCalled();
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  // GOO-1052: the list is read again before each entry, so a delete begun (on this phone or another)
  // while the sweep worked through earlier entries is seen, not its stale first read.
  it('skips an entry begun again while the sweep worked on an earlier one', async () => {
    let rebegun = false;
    const d = deps({
      loadStamped: jest.fn(async () => [
        stamped('old', 90),
        stamped('b', 60, rebegun ? { lastBegunAt: new Date(NOW) } : {}),
      ]),
      redelete: jest.fn(async (entry: StampedEntry) => {
        if (entry.id === 'old') rebegun = true;
        return KEPT;
      }),
    });
    await api.sweepStampedEntries(d);
    expect((d.redelete as jest.Mock).mock.calls.map(([entry]) => entry.id)).toEqual(['old']);
    expect(d.oweCancel).toHaveBeenCalledTimes(1);
  });

  it('skips an entry whose stamp is gone by the time the sweep reaches it', async () => {
    let first = true;
    const d = deps({
      loadStamped: jest.fn(async () => {
        const list = first ? [stamped('old', 90), stamped('b', 60)] : [];
        first = false;
        return list;
      }),
    });
    await api.sweepStampedEntries(d);
    expect((d.redelete as jest.Mock).mock.calls.map(([entry]) => entry.id)).toEqual(['old']);
  });

  it('runs each entry at most once in a sweep, even when its stamp still stands after', async () => {
    const d = deps({
      loadStamped: jest.fn(async () => [stamped('a', 60), stamped('b', 30)]),
      redelete: jest.fn(async () => Promise.reject(new Error('offline'))),
    });
    await api.sweepStampedEntries(d);
    expect((d.redelete as jest.Mock).mock.calls.map(([entry]) => entry.id)).toEqual(['a', 'b']);
  });

  it('reports a list it could not read again mid-sweep, and stops', async () => {
    const failure = new Error('offline');
    let reads = 0;
    const d = deps({
      loadStamped: jest.fn(async () => {
        reads += 1;
        if (reads > 1) throw failure;
        return [stamped('a', 90), stamped('b', 60)];
      }),
    });
    await api.sweepStampedEntries(d);
    expect(d.reportError).toHaveBeenCalledWith(failure);
    expect((d.redelete as jest.Mock).mock.calls.map(([entry]) => entry.id)).toEqual(['a']);
  });

  it('reports a stamped list it could not read, and does nothing else', async () => {
    const failure = new Error('offline');
    const d = deps({ loadStamped: jest.fn(async () => Promise.reject(failure)) });
    await api.sweepStampedEntries(d);
    expect(d.reportError).toHaveBeenCalledWith(failure);
    expect(d.redelete).not.toHaveBeenCalled();
  });
});

describe('runEntryDeleteSweep', () => {
  const session = { uid: 'u1', epoch: 1 };
  function runner(over: Partial<EntryDeleteSweepDeps> = {}) {
    return { ...deps(over), anyInFlight: jest.fn(() => false), drainOwedCancels: jest.fn(async () => undefined) };
  }

  it('sends the owed cancels first, then sweeps, once per session', async () => {
    const d = runner();
    const order: string[] = [];
    d.drainOwedCancels.mockImplementation(async () => {
      order.push('drain');
    });
    (d.loadStamped as jest.Mock).mockImplementation(async () => {
      order.push('load');
      return [];
    });
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('ran');
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('skipped');
    expect(order).toEqual(['drain', 'load']);
  });

  it('sweeps again for a new session or another account', async () => {
    const d = runner();
    await api.runEntryDeleteSweep(session, d);
    await expect(api.runEntryDeleteSweep({ uid: 'u1', epoch: 2 }, d)).resolves.toBe('ran');
    await expect(api.runEntryDeleteSweep({ uid: 'u2', epoch: 2 }, d)).resolves.toBe('ran');
  });

  it('never runs twice at once for an account (a foreground load during a sweep)', async () => {
    let release: () => void = () => {};
    const d = runner({ loadStamped: jest.fn(() => new Promise<StampedEntry[]>((r) => (release = () => r([])))) });
    const first = api.runEntryDeleteSweep(session, d);
    await Promise.resolve();
    await expect(api.runEntryDeleteSweep({ uid: 'u1', epoch: 2 }, d)).resolves.toBe('skipped');
    release();
    await expect(first).resolves.toBe('ran');
  });

  it('lets a later load of the session sweep again when an entry was deferred', async () => {
    const d = runner({
      redelete: jest.fn(async () => ({ kind: 'refused', refusal: 'queue_owes_submit', recordingRemoved: false }) as EntryDeleteResult),
    });
    (d.loadStamped as jest.Mock).mockResolvedValue([stamped('a', 60)]);
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('ran');
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('ran');
    (d.redelete as jest.Mock).mockResolvedValue(DELETED);
    await api.runEntryDeleteSweep(session, d);
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('skipped');
  });

  it('waits for a later load while a delete on this phone is running, without using up the session', async () => {
    const d = runner();
    d.anyInFlight.mockReturnValueOnce(true);
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('skipped');
    expect(d.drainOwedCancels).not.toHaveBeenCalled();
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('ran');
  });

  it('does not sweep when the account changed while the owed cancels were sent', async () => {
    let current = true;
    const d = runner({ isCurrent: jest.fn(() => current) });
    d.drainOwedCancels.mockImplementation(async () => {
      current = false;
    });
    await api.runEntryDeleteSweep(session, d);
    expect(d.loadStamped).not.toHaveBeenCalled();
  });

  it('reports a failure, and frees the account for the next session', async () => {
    const failure = new Error('boom');
    const d = runner();
    d.drainOwedCancels.mockRejectedValueOnce(failure);
    await expect(api.runEntryDeleteSweep(session, d)).resolves.toBe('ran');
    expect(d.reportError).toHaveBeenCalledWith(failure);
    await expect(api.runEntryDeleteSweep({ uid: 'u1', epoch: 2 }, d)).resolves.toBe('ran');
  });
});
