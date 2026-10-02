import {
  LATE_TIMER_GRACE_MS,
  MAX_FETCHES,
  REFETCH_OFFSETS_MS,
  WATCH_WINDOW_MS,
  canFetch,
  remainingRefetchDelays,
} from '../refetchSchedule';

const T0 = 1_000_000;
const END = T0 + WATCH_WINDOW_MS;

describe('remainingRefetchDelays', () => {
  it('schedules every fallback read still ahead, the last at window close', () => {
    expect(REFETCH_OFFSETS_MS).toEqual([30_000, 75_000, WATCH_WINDOW_MS]);
    expect(remainingRefetchDelays(T0, T0)).toEqual([30_000, 75_000, 120_000]);
    expect(remainingRefetchDelays(T0, T0 + 30_000)).toEqual([45_000, 90_000]);
    expect(remainingRefetchDelays(T0, T0 + 100_000)).toEqual([20_000]);
  });

  it('has nothing left once the window has closed', () => {
    expect(remainingRefetchDelays(T0, END)).toEqual([]);
  });
});

describe('canFetch', () => {
  it('fetches inside the window and under the cap', () => {
    expect(canFetch(1, END, END)).toBe(true);
  });

  it('never fetches after the cap, or after the window', () => {
    expect(canFetch(MAX_FETCHES, END, T0)).toBe(false);
    expect(canFetch(1, END, END + 1)).toBe(false);
  });

  it('always makes the first read, even for a completion found after its window', () => {
    expect(canFetch(0, END, END + 600_000)).toBe(true);
  });

  it('lets a late timer or a resume just past the window make its read', () => {
    expect(canFetch(1, END, END + LATE_TIMER_GRACE_MS, LATE_TIMER_GRACE_MS)).toBe(true);
    expect(canFetch(1, END, END + LATE_TIMER_GRACE_MS + 1, LATE_TIMER_GRACE_MS)).toBe(false);
  });
});
