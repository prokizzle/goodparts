import { ENTRY_PUSH_TAP_WAIT_MS, createEntryPushTapRouter } from '../entryPushTapRouter';
import type { EntryPushTap, EntryPushTapCandidate } from '../entryPushTapRoute';

const SENT = Date.UTC(2026, 8, 30, 12, 0, 0);

type State = { loadsApplied: number; entries: EntryPushTapCandidate[] };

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

const finished: EntryPushTapCandidate = {
  id: 'done',
  status: 'enriched',
  createdAt: new Date(SENT - 60_000),
  updatedAt: new Date(SENT - 1_000),
};
const latest: EntryPushTap = { kind: 'latest', outcome: 'completed', sentAtMs: SENT };

describe('createEntryPushTapRouter', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('opens a legacy named entry at once, without waiting for the journal', () => {
    const store = fakeStore({ loadsApplied: 0, entries: [] });
    const navigate = jest.fn();
    createEntryPushTapRouter(store, navigate).route({ kind: 'entry', entryId: 'e1' });
    expect(navigate).toHaveBeenCalledWith('/entry/e1');
    expect(store.listenerCount()).toBe(0);
  });

  it('routes an outcome-only tap at once when the journal has loaded', () => {
    const store = fakeStore({ loadsApplied: 1, entries: [finished] });
    const navigate = jest.fn();
    createEntryPushTapRouter(store, navigate).route(latest);
    expect(navigate).toHaveBeenCalledWith('/entry/done');
  });

  it('waits on a cold start for the first applied load, then chooses from it', () => {
    const store = fakeStore({ loadsApplied: 0, entries: [] });
    const navigate = jest.fn();
    createEntryPushTapRouter(store, navigate).route(latest);
    expect(navigate).not.toHaveBeenCalled();
    store.set({ loadsApplied: 1, entries: [finished] });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/entry/done');
    jest.advanceTimersByTime(ENTRY_PUSH_TAP_WAIT_MS);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('drops the tap when no load lands in time, so a late load never yanks the user', () => {
    const store = fakeStore({ loadsApplied: 0, entries: [] });
    const navigate = jest.fn();
    createEntryPushTapRouter(store, navigate).route(latest);
    jest.advanceTimersByTime(ENTRY_PUSH_TAP_WAIT_MS);
    expect(store.listenerCount()).toBe(0);
    store.set({ loadsApplied: 1, entries: [finished] });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('cancels a pending tap when another arrives', () => {
    const store = fakeStore({ loadsApplied: 0, entries: [] });
    const navigate = jest.fn();
    const router = createEntryPushTapRouter(store, navigate);
    router.route(latest);
    router.route({ kind: 'latest', outcome: 'failed', sentAtMs: SENT });
    expect(store.listenerCount()).toBe(1);
    store.set({ loadsApplied: 1, entries: [finished] });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/journal');
  });

  it('cancels a pending tap on dispose', () => {
    const store = fakeStore({ loadsApplied: 0, entries: [] });
    const navigate = jest.fn();
    const router = createEntryPushTapRouter(store, navigate);
    router.route(latest);
    router.dispose();
    expect(store.listenerCount()).toBe(0);
    store.set({ loadsApplied: 1, entries: [finished] });
    jest.advanceTimersByTime(ENTRY_PUSH_TAP_WAIT_MS);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('disposing with nothing pending is harmless', () => {
    const router = createEntryPushTapRouter(fakeStore({ loadsApplied: 1, entries: [] }), jest.fn());
    expect(() => router.dispose()).not.toThrow();
  });
});
