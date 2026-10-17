import { SECURITY_NOTICE_PUSH_KIND } from '../notificationConstants';
import {
  ENTRY_PUSH_CLOCK_SKEW_MS,
  ENTRY_PUSH_LOOKBACK_MS,
  JOURNAL_ROUTE,
  entryPushTap,
  entryPushTapRoute,
  entryForPush,
  entryPushTapFromResponse,
  notificationDateMs,
  waitForJournalLoad,
  type EntryPushTapCandidate,
} from '../entryPushTapRoute';

const SENT = Date.UTC(2026, 8, 30, 12, 0, 0);
const minutes = (n: number) => n * 60 * 1000;
const at = (offsetMs: number) => new Date(SENT + offsetMs);

function entry(
  id: string,
  status: string,
  createdOffsetMs: number | null,
  updatedOffsetMs: number | null,
): EntryPushTapCandidate {
  return {
    id,
    status,
    createdAt: createdOffsetMs === null ? undefined : at(createdOffsetMs),
    updatedAt: updatedOffsetMs === null ? undefined : at(updatedOffsetMs),
  };
}

describe('entryPushTap', () => {
  it('routes a legacy payload that still names its entry straight to it', () => {
    expect(entryPushTap({ entryId: 'e1', outcome: 'completed' }, SENT))
      .toEqual({ kind: 'entry', entryId: 'e1' });
    expect(entryPushTap({ type: 'entry_updated', entryId: 'e2' }, SENT))
      .toEqual({ kind: 'entry', entryId: 'e2' });
  });

  it('reads an outcome-only payload (GOO-866) as "open the latest result"', () => {
    expect(entryPushTap({ outcome: 'completed' }, SENT))
      .toEqual({ kind: 'latest', outcome: 'completed', sentAtMs: SENT });
    expect(entryPushTap({ outcome: 'failed' }, SENT))
      .toEqual({ kind: 'latest', outcome: 'failed', sentAtMs: SENT });
  });

  it('falls back to now when the notification carries no usable date', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(SENT + 5);
    expect(entryPushTap({ outcome: 'completed' }, undefined))
      .toEqual({ kind: 'latest', outcome: 'completed', sentAtMs: SENT + 5 });
    expect(entryPushTap({ outcome: 'completed' }, Number.NaN))
      .toEqual({ kind: 'latest', outcome: 'completed', sentAtMs: SENT + 5 });
    now.mockRestore();
  });

  it('ignores anything that is not an entry push', () => {
    expect(entryPushTap({ kind: 'goodparts-reminder' }, SENT)).toBeNull();
    expect(entryPushTap({ outcome: 'other' }, SENT)).toBeNull();
    expect(entryPushTap(null, SENT)).toBeNull();
    expect(entryPushTap(undefined, SENT)).toBeNull();
    expect(entryPushTap('completed', SENT)).toBeNull();
  });

  it('ignores a security notice push, so a tap opens the app where the banner is (GOO-920)', () => {
    // The worker sends `{ kind: 'security_notice' }` and nothing else: no outcome, no entryId,
    // no type. Every shipped bundle reads one of those three to route a tap, so none routes it.
    const data = { kind: SECURITY_NOTICE_PUSH_KIND };
    expect(entryPushTap(data, SENT)).toBeNull();
    expect(entryPushTapFromResponse({ notification: { date: SENT, request: { content: { data } } } })).toBeNull();
  });
});

describe('notificationDateMs', () => {
  it('converts the seconds iOS reports', () => {
    expect(notificationDateMs(SENT / 1000)).toBe(SENT);
    expect(entryPushTap({ outcome: 'completed' }, SENT / 1000))
      .toEqual({ kind: 'latest', outcome: 'completed', sentAtMs: SENT });
  });

  it('keeps the milliseconds Android reports', () => {
    expect(notificationDateMs(SENT)).toBe(SENT);
  });
});

describe('entryForPush', () => {
  it('picks the finished entry whose last write is nearest the push', () => {
    const entries = [
      entry('finished-long-ago', 'enriched', -minutes(40), -minutes(30)),
      entry('this-one', 'enriched', -minutes(20), -minutes(1)),
      entry('failed', 'failed', -minutes(3), 0),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('this-one');
    expect(entryForPush(entries, 'failed', SENT)?.id).toBe('failed');
  });

  it('opens a retried older entry, not a newer one that finished earlier', () => {
    // A failed 3h ago, B recorded and enriched 1h ago, then Retry on A completes it now.
    const entries = [
      entry('B', 'enriched', -minutes(60), -minutes(58)),
      entry('A', 'enriched', -minutes(180), -minutes(0.5)),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('A');
  });

  it('opens an entry recorded more than a day ago that a reanalysis just finished', () => {
    const entries = [
      entry('reanalysed', 'enriched', -ENTRY_PUSH_LOOKBACK_MS * 3, -minutes(1)),
      entry('recent', 'enriched', -minutes(90), -minutes(80)),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('reanalysed');
  });

  it('still opens the entry after post-enrichment touched it again after the push', () => {
    const entries = [
      entry('pushed', 'enriched', -minutes(10), minutes(1)),
      entry('earlier', 'enriched', -minutes(30), -minutes(25)),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('pushed');
  });

  it('prefers a finished entry over a newer one still running in a fresh snapshot', () => {
    const entries = [
      entry('A', 'enriched', -minutes(2), -minutes(0.2)),
      entry('B', 'analyzing', -minutes(1), -minutes(0.1)),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('A');
  });

  it('falls back to the oldest running entry when the snapshot predates every result', () => {
    const entries = [
      entry('B', 'analyzing', -minutes(1), -minutes(1)),
      entry('A', 'transcribing', -minutes(3), -minutes(3)),
      entry('other-outcome', 'failed', -minutes(2), 0),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('A');
  });

  it('skips entries in any other state', () => {
    const entries = [entry('saved', 'received-legacy', -minutes(1), 0), entry('bad', 'failed', -minutes(2), 0)];
    expect(entryForPush(entries, 'completed', SENT)).toBeNull();
  });

  it('skips an entry created after the push arrived, allowing for clock skew', () => {
    const entries = [
      entry('recorded-after', 'enriched', ENTRY_PUSH_CLOCK_SKEW_MS + 1, ENTRY_PUSH_CLOCK_SKEW_MS + 2),
      entry('within-skew', 'enriched', ENTRY_PUSH_CLOCK_SKEW_MS, minutes(10)),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('within-skew');
    const running = [
      entry('running-after', 'analyzing', ENTRY_PUSH_CLOCK_SKEW_MS + 1, null),
      entry('running-within', 'analyzing', ENTRY_PUSH_CLOCK_SKEW_MS, null),
    ];
    expect(entryForPush(running, 'completed', SENT)?.id).toBe('running-within');
  });

  it('skips finished entries last written further than the lookback from the push', () => {
    const entries = [
      entry('ancient', 'enriched', -ENTRY_PUSH_LOOKBACK_MS * 2, -ENTRY_PUSH_LOOKBACK_MS - 1),
      entry('edge', 'enriched', -ENTRY_PUSH_LOOKBACK_MS * 2, -ENTRY_PUSH_LOOKBACK_MS),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('edge');
    expect(entryForPush([entries[0]], 'completed', SENT)).toBeNull();
    expect(entryForPush([entry('later', 'enriched', -minutes(1), ENTRY_PUSH_LOOKBACK_MS + 1)], 'completed', SENT))
      .toBeNull();
  });

  it('skips running entries created before the lookback', () => {
    const entries = [
      entry('stuck', 'analyzing', -ENTRY_PUSH_LOOKBACK_MS - 1, null),
      entry('edge', 'analyzing', -ENTRY_PUSH_LOOKBACK_MS, null),
    ];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('edge');
    expect(entryForPush([entries[0]], 'completed', SENT)).toBeNull();
  });

  it('skips entries with no usable creation or update time', () => {
    const entries = [
      entry('undated', 'enriched', null, 0),
      entry('never-written', 'enriched', -minutes(1), null),
      { id: 'invalid', status: 'enriched', createdAt: new Date(Number.NaN), updatedAt: at(0) },
      entry('running-undated', 'analyzing', null, null),
    ];
    expect(entryForPush(entries, 'completed', SENT)).toBeNull();
  });

  it('keeps the first of two equally near candidates', () => {
    const entries = [entry('first', 'enriched', -minutes(5), -minutes(1)), entry('second', 'enriched', -minutes(4), minutes(1))];
    expect(entryForPush(entries, 'completed', SENT)?.id).toBe('first');
    const running = [entry('first', 'analyzing', -minutes(1), null), entry('second', 'analyzing', -minutes(1), null)];
    expect(entryForPush(running, 'completed', SENT)?.id).toBe('first');
  });
});

describe('entryPushTapFromResponse', () => {
  it('reads the tapped notification\'s data and its date', () => {
    const response = { notification: { date: SENT / 1000, request: { content: { data: { outcome: 'failed' } } } } };
    expect(entryPushTapFromResponse(response)).toEqual({ kind: 'latest', outcome: 'failed', sentAtMs: SENT });
  });

  it('is null for no response or a notification that is not an entry push', () => {
    expect(entryPushTapFromResponse(null)).toBeNull();
    expect(entryPushTapFromResponse(undefined)).toBeNull();
    const reminder = { notification: { date: SENT, request: { content: { data: { kind: 'goodparts-reminder' } } } } };
    expect(entryPushTapFromResponse(reminder)).toBeNull();
  });
});

describe('entryPushTapRoute', () => {
  it('opens the named entry for a legacy payload, encoded as a path segment', () => {
    expect(entryPushTapRoute({ kind: 'entry', entryId: 'a/b' }, [])).toBe('/entry/a%2Fb');
  });

  it('opens the latest matching entry for an outcome-only payload', () => {
    const tap = { kind: 'latest', outcome: 'completed', sentAtMs: SENT } as const;
    expect(entryPushTapRoute(tap, [entry('e9', 'enriched', -minutes(2), -minutes(1))])).toBe('/entry/e9');
  });

  it('opens the journal when nothing matches', () => {
    const tap = { kind: 'latest', outcome: 'failed', sentAtMs: SENT } as const;
    expect(entryPushTapRoute(tap, [entry('e9', 'enriched', -minutes(2), -minutes(1))])).toBe(JOURNAL_ROUTE);
    expect(JOURNAL_ROUTE).toBe('/journal');
  });
});

describe('waitForJournalLoad', () => {
  type State = { loadsApplied: number };
  function fakeStore(initial: State) {
    let state = initial;
    const listeners = new Set<(s: State) => void>();
    return {
      getState: () => state,
      subscribe: (listener: (s: State) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      set(next: State) {
        state = next;
        listeners.forEach((l) => l(state));
      },
      listenerCount: () => listeners.size,
    };
  }

  it('runs at once when the journal has already loaded', () => {
    const store = fakeStore({ loadsApplied: 1 });
    const run = jest.fn();
    waitForJournalLoad(store, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.listenerCount()).toBe(0);
  });

  it('waits for a cold-start load to finish, then runs once and unsubscribes', () => {
    const store = fakeStore({ loadsApplied: 0 });
    const run = jest.fn();
    waitForJournalLoad(store, run);
    // A superseded load clears isLoading with nothing applied; that is not a load.
    store.set({ loadsApplied: 0 });
    expect(run).not.toHaveBeenCalled();
    store.set({ loadsApplied: 1 });
    store.set({ loadsApplied: 2 });
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.listenerCount()).toBe(0);
  });

  it('never runs once cancelled', () => {
    const store = fakeStore({ loadsApplied: 0 });
    const run = jest.fn();
    const cancel = waitForJournalLoad(store, run);
    cancel();
    store.set({ loadsApplied: 1 });
    expect(run).not.toHaveBeenCalled();
    expect(store.listenerCount()).toBe(0);
  });

  it('cancelling after it ran is harmless', () => {
    const store = fakeStore({ loadsApplied: 1 });
    const cancel = waitForJournalLoad(store, jest.fn());
    expect(() => cancel()).not.toThrow();
  });
});
