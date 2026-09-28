import {
  MERGE_RETRY_FOLLOW_UP_DELAYS_MS,
  MERGE_RETRY_MAX_FOLLOW_UPS,
  createMergeClaimRetry,
  followUpDelayMs,
  needsFollowUp,
  type MergeClaimRetryDeps,
} from '../mergeClaimRetry';
import type { PendingClaimOutcome } from '../mergeClaimOutcome';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setup(overrides: Partial<MergeClaimRetryDeps> = {}) {
  let storeUid: string | null = 'user-b';
  const isCurrent = jest.fn(() => true);
  const deps: MergeClaimRetryDeps = {
    captureScope: () => ({ uid: storeUid, isCurrent }),
    currentUid: () => storeUid,
    redeem: jest.fn(async (): Promise<PendingClaimOutcome> => ({ kind: 'merged' })),
    reload: jest.fn(async () => true),
    isForeground: () => true,
    ...overrides,
  };
  return {
    deps,
    isCurrent,
    retry: createMergeClaimRetry(deps),
    setStoreUid: (uid: string | null) => {
      storeUid = uid;
    },
  };
}

const kept: PendingClaimOutcome = { kind: 'kept', reason: 'error' };
type Redeem = jest.Mock<Promise<PendingClaimOutcome>, [() => boolean, string]>;
const redeemMock = (): Redeem => jest.fn<Promise<PendingClaimOutcome>, [() => boolean, string]>();

describe('createMergeClaimRetry: the attempt', () => {
  it('does nothing without a session', async () => {
    const { deps, retry, setStoreUid } = setup();
    setStoreUid(null);

    await expect(retry.run()).resolves.toBe('no-session');
    expect(deps.redeem).not.toHaveBeenCalled();
  });

  it('redeems for the account the store is on when the retry runs, with that scope', async () => {
    const { deps, isCurrent, retry, setStoreUid } = setup();
    // Read at call time, not when the listener was registered.
    setStoreUid('user-c');

    await retry.run();

    expect(deps.redeem).toHaveBeenCalledWith(isCurrent, 'user-c');
  });

  it.each<PendingClaimOutcome>([
    { kind: 'busy' },
    { kind: 'none' },
    { kind: 'held', reason: 'destination' },
    { kind: 'kept', reason: 'error' },
    { kind: 'spent', reason: 'not_anonymous' },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ])('does not reload after %o', async (outcome) => {
    const { deps, retry } = setup({ redeem: jest.fn(async () => outcome) });

    await expect(retry.run()).resolves.toBe('nothing-owed');
    expect(deps.reload).not.toHaveBeenCalled();
    retry.cancel();
  });

  it('reloads once after a merge, so the reclaimed journal is on screen', async () => {
    const { deps, retry } = setup();

    await expect(retry.run()).resolves.toBe('reloaded');
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it('reloads after claim_not_found, which an earlier attempt that committed looks like', async () => {
    const { deps, retry } = setup({
      redeem: jest.fn(async (): Promise<PendingClaimOutcome> => ({
        kind: 'spent',
        reason: 'claim_not_found',
      })),
    });

    await expect(retry.run()).resolves.toBe('reloaded');
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it('skips the reload when the store has moved to another account during the redeem', async () => {
    const holder: { setStoreUid?: (uid: string | null) => void } = {};
    const { deps, retry, setStoreUid } = setup({
      redeem: jest.fn(async (): Promise<PendingClaimOutcome> => {
        holder.setStoreUid!('user-c');
        return { kind: 'merged' };
      }),
    });
    holder.setStoreUid = setStoreUid;

    await expect(retry.run()).resolves.toBe('destination-not-current');
    // C's journal is not the one the rows moved into.
    expect(deps.reload).not.toHaveBeenCalled();
  });

  it('still reloads when the store left the account and came back during the redeem', async () => {
    // B -> C -> B: the captured scope is no longer current, but the store is on the uid the rows
    // moved into, so it must show them. An epoch comparison would skip this.
    const { deps, isCurrent, retry } = setup();
    isCurrent.mockReturnValue(false);

    await expect(retry.run()).resolves.toBe('reloaded');
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it('resolves failed, without reloading, if the redeem unexpectedly rejects', async () => {
    const { deps, retry } = setup({ redeem: jest.fn(async () => Promise.reject(new Error('x'))) });

    await expect(retry.run()).resolves.toBe('failed');
    expect(deps.reload).not.toHaveBeenCalled();
  });

  it('reports a reload that did not land, including an unexpected rejection', async () => {
    const unlanded = setup({ reload: jest.fn(async () => false) });
    await expect(unlanded.retry.run()).resolves.toBe('reload-failed');
    unlanded.retry.cancel();

    const rejected = setup({ reload: jest.fn(async () => Promise.reject(new Error('x'))) });
    await expect(rejected.retry.run()).resolves.toBe('reload-failed');
    rejected.retry.cancel();
  });
});

describe('createMergeClaimRetry: follow-ups', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('tries again after a failure that kept the claim, without waiting for a trigger', async () => {
    // Deferred on a connected but failing network, and the user stays in the app: no 'active'
    // event and no reconnect will ever come.
    const redeem = redeemMock().mockResolvedValueOnce(kept).mockResolvedValue({ kind: 'merged' });
    const { deps, retry } = setup({ redeem });

    await retry.run();
    expect(redeem).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(redeem).toHaveBeenCalledTimes(2);
    expect(deps.reload).toHaveBeenCalledTimes(1);

    // Merged and on screen: nothing more is scheduled.
    expect(jest.getTimerCount()).toBe(0);
  });

  it('tries again after being skipped because another attempt held the gate', async () => {
    // A reconnect landing while the resume's attempt is still on the dead connection.
    const redeem = redeemMock().mockResolvedValueOnce({ kind: 'busy' }).mockResolvedValue({
      kind: 'none',
    });
    const { retry } = setup({ redeem });

    await retry.run();
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(redeem).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps reloading for the account until the reload lands, though the claim is spent', async () => {
    // Merged, then the reload fails on a connected but failing network. The claim is gone, so a
    // later redeem finds nothing; the rows would stay hidden without an owed reload.
    const redeem = redeemMock().mockResolvedValueOnce({ kind: 'merged' }).mockResolvedValue({
      kind: 'none',
    });
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { retry } = setup({ redeem, reload });

    await expect(retry.run()).resolves.toBe('reload-failed');

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('drops an owed reload once the store is on another account', async () => {
    const redeem = redeemMock().mockResolvedValueOnce({ kind: 'merged' }).mockResolvedValue({
      kind: 'none',
    });
    const reload = jest.fn(async () => false);
    const { retry, setStoreUid } = setup({ redeem, reload });

    await retry.run();
    // Signed out of B before the follow-up: C's bootstrap loads C for itself.
    setStoreUid('user-c');
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    // And back on B later, nothing is replayed.
    setStoreUid('user-b');
    await expect(retry.run()).resolves.toBe('nothing-owed');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still owes the reload when the redeem unexpectedly rejects on a follow-up', async () => {
    const redeem = redeemMock()
      .mockResolvedValueOnce({ kind: 'merged' })
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValue({ kind: 'none' });
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { retry } = setup({ redeem, reload });

    await retry.run();
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(reload).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[1]);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('abandons an owed reload if the store moves away while the redeem runs', async () => {
    const holder: { setStoreUid?: (uid: string | null) => void } = {};
    const redeem = redeemMock()
      .mockResolvedValueOnce({ kind: 'merged' })
      .mockImplementationOnce(async () => {
        holder.setStoreUid!('user-c');
        return { kind: 'none' };
      })
      .mockResolvedValue({ kind: 'none' });
    const reload = jest.fn(async () => false);
    const { retry, setStoreUid } = setup({ redeem, reload });
    holder.setStoreUid = setStoreUid;

    await retry.run();
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not follow up when the attempt left nothing for it to do', async () => {
    const outcomes: PendingClaimOutcome[] = [
      { kind: 'none' },
      { kind: 'merged' },
      { kind: 'held', reason: 'destination' },
      { kind: 'spent', reason: 'claim_not_found' },
      { kind: 'kept', reason: 'session_mismatch' },
      { kind: 'kept', reason: 'session_moved' },
    ];
    for (const outcome of outcomes) {
      const { retry } = setup({ redeem: jest.fn(async () => outcome) });
      await retry.run();
      expect(jest.getTimerCount()).toBe(0);
    }
  });

  it('does not follow up when no redemption answered', async () => {
    const noSession = setup();
    noSession.setStoreUid(null);
    await noSession.retry.run();
    expect(jest.getTimerCount()).toBe(0);

    const rejected = setup({ redeem: jest.fn(async () => Promise.reject(new Error('x'))) });
    await rejected.retry.run();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('backs off between follow-ups and stops at the cap', async () => {
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => kept);
    const { retry } = setup({ redeem });

    await retry.run();
    for (let i = 0; i < MERGE_RETRY_MAX_FOLLOW_UPS; i++) {
      // One tick short of the delay does nothing; the delay itself runs the next attempt.
      await jest.advanceTimersByTimeAsync(followUpDelayMs(i) - 1);
      expect(redeem).toHaveBeenCalledTimes(i + 1);
      await jest.advanceTimersByTimeAsync(1);
      expect(redeem).toHaveBeenCalledTimes(i + 2);
    }

    // The cap is reached: the last attempt schedules nothing.
    expect(jest.getTimerCount()).toBe(0);
  });

  it('restarts the backoff on a new trigger', async () => {
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => kept);
    const schedule = jest.fn((_run: () => void, _ms: number) => () => {});
    const { retry } = setup({ redeem, schedule });

    await retry.run();
    await retry.run();

    expect(schedule.mock.calls.map(([, ms]) => ms)).toEqual([
      MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0],
      MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0],
    ]);
  });

  it('gives overlapping triggers their own backoff, so neither skips a step', async () => {
    // A resume and a reconnect a moment apart, both failing. Sharing one counter would schedule the
    // second at the 30s step instead of the first 15s one.
    const first = deferred<PendingClaimOutcome>();
    const second = deferred<PendingClaimOutcome>();
    const redeem = redeemMock()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const schedule = jest.fn((_run: () => void, _ms: number) => () => {});
    const { retry } = setup({ redeem, schedule });

    const a = retry.run();
    const b = retry.run();
    first.resolve(kept);
    await a;
    second.resolve(kept);
    await b;

    expect(schedule.mock.calls.map(([, ms]) => ms)).toEqual([
      MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0],
      MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0],
    ]);
  });

  it('keeps only the follow-up from the attempt that finished last', async () => {
    const first = deferred<PendingClaimOutcome>();
    const redeem = redeemMock()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ kind: 'busy' })
      .mockResolvedValue({ kind: 'none' });
    const { retry } = setup({ redeem });

    const slow = retry.run();
    await retry.run(); // skipped as busy while the first holds the gate: schedules a follow-up
    expect(jest.getTimerCount()).toBe(1);

    first.resolve(kept);
    await slow;
    // The first attempt's answer is newer; its follow-up replaced the busy one rather than adding.
    expect(jest.getTimerCount()).toBe(1);
  });

  it('does nothing when a follow-up comes due in the background', async () => {
    let foreground = true;
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => kept);
    const { retry } = setup({ redeem, isForeground: () => foreground });

    await retry.run();
    foreground = false;
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    // The next return to the foreground is a trigger of its own.
    expect(redeem).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('starts a chain from a bootstrap outcome that kept the claim, without attempting now', async () => {
    // A deferred sign-in re-bootstraps, and that bootstrap's redeem fails the same way. The user
    // stays in the app, so no trigger of this module will ever run.
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => ({ kind: 'merged' }));
    const { deps, retry } = setup({ redeem });

    retry.scheduleAfter(kept, 'user-b', true);
    expect(redeem).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(redeem).toHaveBeenCalledTimes(1);
    expect(deps.reload).toHaveBeenCalledTimes(1);
  });

  it('starts a chain from a bootstrap that found the gate busy', async () => {
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => ({ kind: 'none' }));
    const { retry } = setup({ redeem });

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(redeem).toHaveBeenCalledTimes(1);
  });

  it('runs the purchase reconciliation callback when a follow-up completes the merge', async () => {
    const onAnonymousClaimed = jest.fn();
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => ({ kind: 'merged' }));
    const { retry } = setup({ redeem });

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(onAnonymousClaimed).toHaveBeenCalledWith('user-b');
  });

  it('clears the purchase callback after the claim completes', async () => {
    const onAnonymousClaimed = jest.fn().mockRejectedValue(new Error('sync unavailable'));
    const { retry } = setup();

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    await retry.run();

    expect(onAnonymousClaimed).toHaveBeenCalledTimes(1);
  });

  it('does not reuse a pending callback for a different account', async () => {
    const onAnonymousClaimed = jest.fn();
    const holder: { setStoreUid?: (uid: string | null) => void } = {};
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => {
      holder.setStoreUid!('user-c');
      return { kind: 'merged' };
    });
    const { retry, setStoreUid } = setup({ redeem });
    holder.setStoreUid = setStoreUid;

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(onAnonymousClaimed).not.toHaveBeenCalled();
  });

  it('drops a pending callback when a retry starts on another account', async () => {
    const onAnonymousClaimed = jest.fn();
    const { retry, setStoreUid } = setup();

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    setStoreUid('user-c');
    await retry.run();

    expect(onAnonymousClaimed).not.toHaveBeenCalled();
  });

  it('replaces callbacks by account and clears them for terminal outcomes', async () => {
    const oldCallback = jest.fn();
    const currentCallback = jest.fn();
    const { retry } = setup();

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, oldCallback);
    retry.scheduleAfter({ kind: 'busy' }, 'user-c', true, currentCallback);
    retry.scheduleAfter({ kind: 'none' }, 'user-c', true);
    await retry.run();

    expect(oldCallback).not.toHaveBeenCalled();
    expect(currentCallback).not.toHaveBeenCalled();
  });

  it('clears the callback when reload debt ends without a committed merge', async () => {
    const onAnonymousClaimed = jest.fn();
    const redeem = jest.fn<Promise<PendingClaimOutcome>, [() => boolean, string]>()
      .mockResolvedValue({ kind: 'none' });
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { retry } = setup({ redeem, reload });

    retry.scheduleAfter({ kind: 'merged' }, 'user-b', false, onAnonymousClaimed);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[1]);
    await retry.run();

    expect(onAnonymousClaimed).not.toHaveBeenCalled();
  });

  it('does not clear a newer callback when an older claim finishes late', async () => {
    const olderOutcome = deferred<PendingClaimOutcome>();
    const olderCallback = jest.fn();
    const newerCallback = jest.fn();
    const redeem = jest.fn()
      .mockReturnValueOnce(olderOutcome.promise)
      .mockResolvedValue({ kind: 'merged' });
    const { retry } = setup({ redeem });

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, olderCallback);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, newerCallback);
    olderOutcome.resolve({ kind: 'merged' });
    await Promise.resolve();
    await Promise.resolve();
    await retry.run();

    expect(olderCallback).toHaveBeenCalledTimes(1);
    expect(newerCallback).toHaveBeenCalledTimes(1);
  });

  it('keeps the callback when a later bootstrap replaces the follow-up and the claim was consumed', async () => {
    const onAnonymousClaimed = jest.fn();
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => ({
      kind: 'spent',
      reason: 'claim_not_found',
      consumed: true,
    }));
    const { retry } = setup({ redeem });

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);

    expect(onAnonymousClaimed).toHaveBeenCalledWith('user-b');
  });

  it.each<PendingClaimOutcome>([
    { kind: 'merged' },
    { kind: 'spent', reason: 'claim_not_found', consumed: true },
  ])('runs a pending purchase callback when a later bootstrap settles with %o', async (outcome) => {
    const onAnonymousClaimed = jest.fn();
    const { retry } = setup();

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    retry.scheduleAfter(outcome, 'user-b', true);
    await Promise.resolve();

    expect(onAnonymousClaimed).toHaveBeenCalledWith('user-b');
    retry.cancel();
  });

  it('does not dispatch a completed bootstrap callback after its account signs out', async () => {
    const callback = jest.fn();
    const { retry, setStoreUid } = setup();
    retry.scheduleAfter({ kind: 'merged' }, 'user-b', true, callback);
    setStoreUid(null);
    await Promise.resolve();
    expect(callback).not.toHaveBeenCalled();
  });

  it.each([
    ['a different uid is current', 'user-c', true],
    ['the captured scope is stale', 'user-b', false],
  ])('does not dispatch a completed bootstrap callback when %s', async (_reason, currentUid, scopeIsCurrent) => {
    const callback = jest.fn();
    const { isCurrent, retry, setStoreUid } = setup();
    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, callback);
    setStoreUid(currentUid);
    isCurrent.mockReturnValue(scopeIsCurrent);
    retry.scheduleAfter({ kind: 'merged' }, 'user-b', true);
    await Promise.resolve();
    expect(callback).not.toHaveBeenCalled();
  });

  it('drops a retained callback when a retry observes no session', async () => {
    const callback = jest.fn();
    const { retry, setStoreUid } = setup();
    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, callback);
    setStoreUid(null);
    await expect(retry.run()).resolves.toBe('no-session');
    setStoreUid('user-b');
    retry.scheduleAfter({ kind: 'merged' }, 'user-b', true);
    await Promise.resolve();
    expect(callback).not.toHaveBeenCalled();
  });

  it('keeps the committed merge when a pending purchase callback rejects', async () => {
    const onAnonymousClaimed = jest.fn().mockRejectedValue(new Error('sync unavailable'));
    const { retry } = setup();

    retry.scheduleAfter({ kind: 'busy' }, 'user-b', true, onAnonymousClaimed);
    retry.scheduleAfter({ kind: 'merged' }, 'user-b', true);
    await Promise.resolve();
    await Promise.resolve();

    expect(onAnonymousClaimed).toHaveBeenCalledWith('user-b');
    await retry.run();
    expect(onAnonymousClaimed).toHaveBeenCalledTimes(1);
  });

  it('ends a chain in progress when a bootstrap outcome needs no follow-up', async () => {
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => kept);
    const { retry } = setup({ redeem });

    await retry.run();
    expect(jest.getTimerCount()).toBe(1);

    // The bootstrap merged in the meantime and its load landed: there is nothing left to follow up.
    retry.scheduleAfter({ kind: 'merged' }, 'user-b', true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('owes a reload when the bootstrap merged but its own load did not land', async () => {
    // The bootstrap's loadAll records a failure and resolves; the rows moved but are not on screen.
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => ({ kind: 'none' }));
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { retry } = setup({ redeem, reload });

    retry.scheduleAfter({ kind: 'merged' }, 'user-b', false);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(reload).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[1]);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('settles an owed reload when a later bootstrap load lands', async () => {
    const redeem = redeemMock().mockResolvedValueOnce({ kind: 'merged' }).mockResolvedValue({
      kind: 'none',
    });
    const reload = jest.fn(async () => false);
    const { retry } = setup({ redeem, reload });

    await retry.run(); // merged, reload failed: owed
    // A re-bootstrap for the same account finds no claim, and its load lands.
    retry.scheduleAfter({ kind: 'none' }, 'user-b', true);

    expect(jest.getTimerCount()).toBe(0);
    await expect(retry.run()).resolves.toBe('nothing-owed');
  });

  it('keeps an owed reload through a bootstrap whose own load also failed', async () => {
    const redeem = redeemMock().mockResolvedValueOnce({ kind: 'merged' }).mockResolvedValue({
      kind: 'none',
    });
    const reload = jest.fn(async () => false);
    const { retry } = setup({ redeem, reload });

    await retry.run();
    retry.scheduleAfter({ kind: 'none' }, 'user-b', false);

    expect(jest.getTimerCount()).toBe(1);
    retry.cancel();
  });

  it('does not follow up a bootstrap that settled nothing and owes nothing', async () => {
    const { retry } = setup();

    retry.scheduleAfter({ kind: 'none' }, 'user-b', false);

    expect(jest.getTimerCount()).toBe(0);
  });

  it('restarts the backoff when a bootstrap outcome starts a chain', async () => {
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => kept);
    const schedule = jest.fn((_run: () => void, _ms: number) => () => {});
    const { retry } = setup({ redeem, schedule });

    retry.scheduleAfter(kept, 'user-b', true);
    retry.scheduleAfter(kept, 'user-b', true);

    expect(schedule.mock.calls.map(([, ms]) => ms)).toEqual([
      MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0],
      MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0],
    ]);
  });

  it("outlasts the claim's one-hour lifetime before the cap", () => {
    const total = Array.from({ length: MERGE_RETRY_MAX_FOLLOW_UPS }, (_, i) =>
      followUpDelayMs(i),
    ).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(60 * 60 * 1000);
  });

  it('cancels a scheduled follow-up', async () => {
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => kept);
    const { retry } = setup({ redeem });

    await retry.run();
    retry.cancel();
    retry.cancel();

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(redeem).toHaveBeenCalledTimes(1);
  });
});

describe('createMergeClaimRetry: the failure notice', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const notFound = (): PendingClaimOutcome => ({ kind: 'spent', reason: 'claim_not_found' });
  const notAnonymous = (): PendingClaimOutcome => ({ kind: 'spent', reason: 'not_anonymous' });

  it('shows not_anonymous once, at once, without a reload', async () => {
    const onClaimNotice = jest.fn();
    const { deps, retry } = setup({ redeem: jest.fn(async () => notAnonymous()), onClaimNotice });

    await retry.run();

    expect(onClaimNotice).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledWith('not_anonymous');
    expect(deps.reload).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('shows claim_not_found in the same attempt when its reload lands', async () => {
    // A genuinely expired claim on a working network: the journal reloads fine, and that must not
    // swallow the notice.
    const onClaimNotice = jest.fn();
    const { retry } = setup({ redeem: jest.fn(async () => notFound()), onClaimNotice });

    await expect(retry.run()).resolves.toBe('reloaded');

    expect(onClaimNotice).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledWith('claim_not_found');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('reloads once and fans out mixed multi-claim notices without duplicates', async () => {
    const onClaimNotice = jest.fn();
    const outcomes: PendingClaimOutcome[] = [notAnonymous(), notFound()];
    const aggregate: PendingClaimOutcome = { kind: 'spent', reason: 'claim_not_found', outcomes };
    const { deps, retry } = setup({ redeem: jest.fn(async () => aggregate), onClaimNotice });

    await expect(retry.run()).resolves.toBe('reloaded');
    expect(deps.reload).toHaveBeenCalledTimes(1);
    expect(onClaimNotice.mock.calls).toEqual([['not_anonymous'], ['claim_not_found']]);

    retry.scheduleAfter(aggregate, 'user-b', true);
    expect(onClaimNotice).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps each claim_not_found notice owed when the first reload fails', async () => {
    const onClaimNotice = jest.fn();
    const aggregate: PendingClaimOutcome = {
      kind: 'spent',
      reason: 'claim_not_found',
      outcomes: [notFound(), notFound()],
    };
    const redeem = redeemMock().mockResolvedValueOnce(aggregate).mockResolvedValue({ kind: 'none' });
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { deps, retry } = setup({ redeem, reload, onClaimNotice });

    await expect(retry.run()).resolves.toBe('reload-failed');
    expect(onClaimNotice).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(deps.reload).toHaveBeenCalledTimes(2);
    expect(onClaimNotice.mock.calls).toEqual([['claim_not_found'], ['claim_not_found']]);
  });

  it('says nothing while a follow-up still owes the reload, then shows it once that reload lands', async () => {
    const onClaimNotice = jest.fn();
    const redeem = redeemMock().mockResolvedValueOnce(notFound()).mockResolvedValue({ kind: 'none' });
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { retry } = setup({ redeem, reload, onClaimNotice });

    await expect(retry.run()).resolves.toBe('reload-failed');
    expect(jest.getTimerCount()).toBe(1);
    expect(onClaimNotice).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(onClaimNotice).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledWith('claim_not_found');
    expect(jest.getTimerCount()).toBe(0);

    // Once per claim: a later trigger has nothing left to show.
    await retry.run();
    expect(onClaimNotice).toHaveBeenCalledTimes(1);
  });

  it('keeps the notice owed past the follow-up cap, for the next trigger whose reload lands', async () => {
    const onClaimNotice = jest.fn();
    let online = false;
    const redeem = redeemMock().mockResolvedValueOnce(notFound()).mockResolvedValue({ kind: 'none' });
    const reload = jest.fn(async () => online);
    const { retry } = setup({ redeem, reload, onClaimNotice });

    await retry.run();
    for (let i = 0; i < MERGE_RETRY_MAX_FOLLOW_UPS; i++) {
      await jest.advanceTimersByTimeAsync(followUpDelayMs(i));
    }
    expect(reload).toHaveBeenCalledTimes(MERGE_RETRY_MAX_FOLLOW_UPS + 1);
    expect(jest.getTimerCount()).toBe(0);
    expect(onClaimNotice).not.toHaveBeenCalled();

    online = true;
    await retry.run();
    expect(onClaimNotice).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledWith('claim_not_found');
  });

  it('keeps the notice owed through a follow-up that comes due in the background', async () => {
    const onClaimNotice = jest.fn();
    let foreground = true;
    const redeem = redeemMock().mockResolvedValueOnce(notFound()).mockResolvedValue({ kind: 'none' });
    const reload = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const { retry } = setup({ redeem, reload, onClaimNotice, isForeground: () => foreground });

    await retry.run();
    foreground = false;
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(jest.getTimerCount()).toBe(0);
    expect(onClaimNotice).not.toHaveBeenCalled();

    foreground = true;
    await retry.run();
    expect(onClaimNotice).toHaveBeenCalledTimes(1);
  });

  it('drops an owed notice once the store is on another account', async () => {
    const onClaimNotice = jest.fn();
    let online = false;
    const redeem = redeemMock().mockResolvedValueOnce(notFound()).mockResolvedValue({ kind: 'none' });
    const reload = jest.fn(async () => online);
    const { retry, setStoreUid } = setup({ redeem, reload, onClaimNotice });

    await retry.run();
    setStoreUid('user-c');
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(jest.getTimerCount()).toBe(0);

    // Back on B with a working network, nothing is replayed, as for the reload itself.
    setStoreUid('user-b');
    online = true;
    await expect(retry.run()).resolves.toBe('nothing-owed');
    retry.scheduleAfter({ kind: 'none' }, 'user-b', true);
    expect(onClaimNotice).not.toHaveBeenCalled();
  });

  it('does not show a notice after the store moved to another account during the redeem', async () => {
    const holder: { setStoreUid?: (uid: string | null) => void } = {};
    const onClaimNotice = jest.fn();
    const { retry, setStoreUid } = setup({
      onClaimNotice,
      redeem: jest.fn(async (): Promise<PendingClaimOutcome> => {
        holder.setStoreUid!('user-c');
        return notAnonymous();
      }),
    });
    holder.setStoreUid = setStoreUid;

    await expect(retry.run()).resolves.toBe('destination-not-current');

    expect(onClaimNotice).not.toHaveBeenCalled();
  });

  it('drops the notice when the store moves to another account during the reload', async () => {
    const holder: { setStoreUid?: (uid: string | null) => void } = {};
    const onClaimNotice = jest.fn();
    const redeem = redeemMock().mockResolvedValueOnce(notFound()).mockResolvedValue({ kind: 'none' });
    const reload = jest
      .fn<Promise<boolean>, []>()
      .mockImplementationOnce(async () => {
        // As the store's real reload does: its scope moved to C, so it did not land for B.
        holder.setStoreUid!('user-c');
        return false;
      })
      .mockResolvedValue(true);
    const { retry, setStoreUid } = setup({ onClaimNotice, redeem, reload });
    holder.setStoreUid = setStoreUid;

    await expect(retry.run()).resolves.toBe('reload-failed');
    expect(onClaimNotice).not.toHaveBeenCalled();

    // Straight back to B, with no step for C in between: the reload debt to B is still paid, as
    // before this notice existed, but the notice went when the store was seen on C.
    setStoreUid('user-b');
    await expect(retry.run()).resolves.toBe('reloaded');
    expect(reload).toHaveBeenCalledTimes(2);
    retry.scheduleAfter({ kind: 'none' }, 'user-b', true);
    expect(onClaimNotice).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('never shows a claim_not_found proven consumed, though it still reloads the moved rows', async () => {
    const onClaimNotice = jest.fn();
    const { deps, retry } = setup({
      onClaimNotice,
      redeem: jest.fn(async (): Promise<PendingClaimOutcome> => ({
        kind: 'spent',
        reason: 'claim_not_found',
        consumed: true,
      })),
    });

    await expect(retry.run()).resolves.toBe('reloaded');
    retry.scheduleAfter({ kind: 'spent', reason: 'claim_not_found', consumed: true }, 'user-b', true);

    expect(deps.reload).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).not.toHaveBeenCalled();
  });

  it('does not show a bootstrap outcome for an account the store has left', () => {
    const onClaimNotice = jest.fn();
    const { retry, setStoreUid } = setup({ onClaimNotice });
    setStoreUid('user-c');

    retry.scheduleAfter(notAnonymous(), 'user-b', true);
    retry.scheduleAfter(notFound(), 'user-b', true);

    expect(onClaimNotice).not.toHaveBeenCalled();
    retry.cancel();
  });

  it('shows a bootstrap claim_not_found once when both of its hand-overs reach the retry', () => {
    const onClaimNotice = jest.fn();
    const { retry } = setup({ onClaimNotice });
    const claim = notFound();

    // Before the load: owed, with a follow-up in case the load never settles.
    retry.scheduleAfter(claim, 'user-b', false);
    expect(onClaimNotice).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(1);

    // After the load landed: the same outcome object again.
    retry.scheduleAfter(claim, 'user-b', true);
    expect(onClaimNotice).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledWith('claim_not_found');
    expect(jest.getTimerCount()).toBe(0);
  });

  it("shows it once when the first hand-over's follow-up lands before the second hand-over", async () => {
    const onClaimNotice = jest.fn();
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => ({ kind: 'none' }));
    const { deps, retry } = setup({ redeem, onClaimNotice });
    const claim = notFound();

    retry.scheduleAfter(claim, 'user-b', false);
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(deps.reload).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledTimes(1);

    retry.scheduleAfter(claim, 'user-b', true);
    expect(onClaimNotice).toHaveBeenCalledTimes(1);
  });

  it('shows a bootstrap not_anonymous at once and schedules nothing', () => {
    const onClaimNotice = jest.fn();
    const { retry } = setup({ onClaimNotice });

    retry.scheduleAfter(notAnonymous(), 'user-b', false);

    expect(onClaimNotice).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).toHaveBeenCalledWith('not_anonymous');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('never shows a repeat of a token this process already saw spent, though it still reloads', async () => {
    const onClaimNotice = jest.fn();
    const { deps, retry } = setup({
      onClaimNotice,
      redeem: jest.fn(async (): Promise<PendingClaimOutcome> => ({
        kind: 'spent',
        reason: 'claim_not_found',
        repeat: true,
      })),
    });

    await expect(retry.run()).resolves.toBe('reloaded');

    expect(deps.reload).toHaveBeenCalledTimes(1);
    expect(onClaimNotice).not.toHaveBeenCalled();
  });
});

describe('needsFollowUp', () => {
  it.each<PendingClaimOutcome>([
    { kind: 'busy' },
    { kind: 'kept', reason: 'error' },
    { kind: 'kept', reason: 'aborted' },
    { kind: 'kept', reason: 'error', outcomes: [{ kind: 'merged' }, { kind: 'kept', reason: 'error' }] },
    // A storage read or binding failure, not an answer about the claim.
    { kind: 'held', reason: 'destination-unknown' },
  ])('follows up after %o', (outcome) => {
    expect(needsFollowUp(outcome)).toBe(true);
  });

  it.each<PendingClaimOutcome>([
    { kind: 'none' },
    { kind: 'merged' },
    { kind: 'held', reason: 'not-permanent' },
    { kind: 'held', reason: 'destination' },
    { kind: 'held', reason: 'session-moved' },
    { kind: 'spent', reason: 'cannot_claim_self' },
    { kind: 'kept', reason: 'session_mismatch' },
    { kind: 'kept', reason: 'session_moved' },
  ])('does not follow up after %o', (outcome) => {
    expect(needsFollowUp(outcome)).toBe(false);
  });
});

describe('followUpDelayMs', () => {
  it('walks the delays and then repeats the last', () => {
    const last = MERGE_RETRY_FOLLOW_UP_DELAYS_MS[MERGE_RETRY_FOLLOW_UP_DELAYS_MS.length - 1];
    expect(followUpDelayMs(0)).toBe(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(followUpDelayMs(1)).toBe(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[1]);
    expect(followUpDelayMs(MERGE_RETRY_FOLLOW_UP_DELAYS_MS.length + 5)).toBe(last);
  });
});
