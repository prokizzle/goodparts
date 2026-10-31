import { fromPostgrestError } from '../../utils/errors';
import { gateRejectionMessage, isExpectedGateRejection } from '../../data/trial';
import { classifyTranscriptionFailure } from '../transcriptionRetryPolicy';
import { shouldDiscardUploadedAudio } from '../audioCleanupPolicy';
import { PURCHASE_UNCONFIRMED_MESSAGE } from '../recordingFlowMessages';
import {
  PURCHASE_SYNC_RETRY_DELAYS_MS,
  PurchaseSyncCancelledError,
  PurchaseUnconfirmedError,
  admitWhilePurchaseSyncs,
  trialRefusalStep,
} from '../purchaseSyncAdmission';

// GOO-764. A first purchase unlocks the app through the RevenueCat SDK at once, but the server
// learns of it only when the webhook reaches the worker. A take admitted in between is refused
// with trial_exhausted. These pin what the app does with that refusal.

/** The refusal as both admit paths throw it: supabase-js's error through fromPostgrestError. */
const refused = () => fromPostgrestError({ message: 'trial_exhausted', code: 'P0001', details: null, hint: null });

describe('trialRefusalStep', () => {
  it('waits out the schedule while the device holds the entitlement, then gives up', () => {
    PURCHASE_SYNC_RETRY_DELAYS_MS.forEach((delayMs, spent) => {
      expect(trialRefusalStep(refused(), true, spent)).toEqual({ kind: 'wait', delayMs });
    });
    expect(trialRefusalStep(refused(), true, PURCHASE_SYNC_RETRY_DELAYS_MS.length)).toEqual({ kind: 'unconfirmed' });
  });

  it('sells, as before, when the device holds no entitlement', () => {
    expect(trialRefusalStep(refused(), false, 0)).toEqual({ kind: 'paywall' });
    // Whatever the waits so far: a purchase that lapsed mid-wait is not one to wait for.
    expect(trialRefusalStep(refused(), false, 2)).toEqual({ kind: 'paywall' });
  });

  it('leaves every other failure to the drain, entitled or not', () => {
    for (const e of [
      fromPostgrestError({ message: 'daily_quota_exceeded', code: 'P0001' }),
      new Error('Network request failed'),
      new Error('session_mismatch'),
      null,
    ]) {
      expect(trialRefusalStep(e, true, 0)).toEqual({ kind: 'rethrow' });
      expect(trialRefusalStep(e, false, 0)).toEqual({ kind: 'rethrow' });
    }
  });

  // The budget is the point of the schedule: long enough to cover a webhook that lands in
  // seconds, short enough that the drain, which holds its one worker for it, moves on in under a
  // minute. A test asserts the total, so changing one delay cannot quietly change it.
  it('spans between half a minute and a minute in total', () => {
    const total = PURCHASE_SYNC_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);
    expect(total).toBeGreaterThanOrEqual(30_000);
    expect(total).toBeLessThan(60_000);
    expect(PURCHASE_SYNC_RETRY_DELAYS_MS[0]).toBeLessThanOrEqual(2_000);
  });
});

describe('PurchaseUnconfirmedError', () => {
  it('carries the copy the failed card shows, and the refusal it ended on', () => {
    const refusal = refused();
    const e = new PurchaseUnconfirmedError(refusal);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PurchaseUnconfirmedError');
    expect(e.message).toBe(PURCHASE_UNCONFIRMED_MESSAGE);
    expect(e.cause).toBe(refusal);
  });

  // What the drain does with it follows from these: a failed card with Retry, never a silent
  // network retry, never the out-of-free-entries copy. And the upload goes: its last admit was a
  // trial refusal, which proves no entry references the object, and Retry uploads the WAV afresh.
  it('reads to the drain as a terminal failure that is not the gate, and frees the upload', () => {
    const e = new PurchaseUnconfirmedError(refused());
    expect(isExpectedGateRejection(e)).toBe(false);
    expect(gateRejectionMessage(e, 'android')).toBeNull();
    expect(classifyTranscriptionFailure(e, isExpectedGateRejection(e))).toBe('terminal');
    expect(shouldDiscardUploadedAudio(e)).toBe(true);
  });
});

describe('PurchaseSyncCancelledError', () => {
  it('carries the refusal the last admit ended on', () => {
    const refusal = refused();
    const e = new PurchaseSyncCancelledError(refusal);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PurchaseSyncCancelledError');
    expect(e.cause).toBe(refusal);
  });

  // The drain never shows it: a discard is in flight whenever it is thrown, and the drain lets
  // such a take go without a card or a report. What it does decide is the long take's upload,
  // which the discard itself never deletes, so it must go here or nowhere.
  it('frees the upload on the strength of the refusal, and is neither the gate nor a network blip', () => {
    const e = new PurchaseSyncCancelledError(refused());
    expect(isExpectedGateRejection(e)).toBe(false);
    expect(gateRejectionMessage(e, 'android')).toBeNull();
    expect(classifyTranscriptionFailure(e, isExpectedGateRejection(e))).toBe('terminal');
    expect(shouldDiscardUploadedAudio(e)).toBe(true);
  });
});

describe('admitWhilePurchaseSyncs', () => {
  interface HarnessOptions {
    /** The device's snapshot of the entitlement, as the provider last rendered it. */
    snapshot?: boolean | (() => boolean);
    /** What RevenueCat says when asked afresh, or the error the ask fails with. */
    fresh?: boolean | Error;
  }

  function harness(results: (string | Error)[], { snapshot = true, fresh }: HarnessOptions = {}) {
    const admit = jest.fn(async () => {
      const next = results.shift();
      if (next instanceof Error) throw next;
      return next;
    });
    const openPaywall = jest.fn();
    const waits: number[] = [];
    const wait = jest.fn(async (ms: number) => {
      waits.push(ms);
    });
    const isEntitled = jest.fn(typeof snapshot === 'function' ? snapshot : () => snapshot);
    // Unless a case says otherwise, the fresh answer agrees with the snapshot.
    const refreshEntitlement = jest.fn(async () => {
      const answer = fresh ?? isEntitled();
      if (answer instanceof Error) throw answer;
      return answer;
    });
    const run = admitWhilePurchaseSyncs(admit, { isEntitled, refreshEntitlement, openPaywall, wait });
    return { admit, openPaywall, waits, isEntitled, refreshEntitlement, run };
  }

  it('admits on the first try without waiting or asking RevenueCat', async () => {
    const h = harness(['entry-1']);
    await expect(h.run).resolves.toBe('entry-1');
    expect(h.admit).toHaveBeenCalledTimes(1);
    expect(h.waits).toEqual([]);
    expect(h.refreshEntitlement).not.toHaveBeenCalled();
  });

  it('keeps an entitled take out of the paywall and admits it once the server has the purchase', async () => {
    const h = harness([refused(), refused(), 'entry-1']);
    await expect(h.run).resolves.toBe('entry-1');
    expect(h.admit).toHaveBeenCalledTimes(3);
    expect(h.waits).toEqual(PURCHASE_SYNC_RETRY_DELAYS_MS.slice(0, 2));
    expect(h.openPaywall).not.toHaveBeenCalled();
  });

  it('fails an entitled take with the purchase copy once the schedule is spent, still without the paywall', async () => {
    const last = refused();
    const h = harness([...Array.from({ length: PURCHASE_SYNC_RETRY_DELAYS_MS.length }, refused), last]);
    const failure = await h.run.catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(PurchaseUnconfirmedError);
    // The refusal it ended on travels with it: the drain frees the upload on its strength.
    expect((failure as PurchaseUnconfirmedError).cause).toBe(last);
    expect(h.admit).toHaveBeenCalledTimes(PURCHASE_SYNC_RETRY_DELAYS_MS.length + 1);
    expect(h.waits).toEqual([...PURCHASE_SYNC_RETRY_DELAYS_MS]);
    expect(h.openPaywall).not.toHaveBeenCalled();
  });

  it('opens the paywall and rethrows the refusal itself for a take with no entitlement', async () => {
    const refusal = refused();
    const h = harness([refusal], { snapshot: false });
    await expect(h.run).rejects.toBe(refusal);
    expect(h.openPaywall).toHaveBeenCalledTimes(1);
    expect(h.admit).toHaveBeenCalledTimes(1);
    expect(h.waits).toEqual([]);
  });

  // The snapshot is RevenueCat's cached customer info as the provider last rendered it, which it
  // refreshes only at launch, sign-in, purchase, restore and on the Settings tab. A subscription
  // that lapsed or was transferred to another account since still reads as held there, and
  // trusting it would put someone with nothing to wait for through the whole schedule and then
  // "still being confirmed", instead of the paywall.
  it('asks RevenueCat afresh at the first refusal, and sells when the device only thought it was entitled', async () => {
    const refusal = refused();
    const h = harness([refusal], { snapshot: true, fresh: false });
    await expect(h.run).rejects.toBe(refusal);
    expect(h.refreshEntitlement).toHaveBeenCalledTimes(1);
    expect(h.openPaywall).toHaveBeenCalledTimes(1);
    expect(h.waits).toEqual([]);
    expect(h.admit).toHaveBeenCalledTimes(1);
  });

  it('waits on the fresh answer when it says entitled, whatever the snapshot said', async () => {
    const h = harness([refused(), 'entry-1'], { snapshot: false, fresh: true });
    await expect(h.run).resolves.toBe('entry-1');
    expect(h.refreshEntitlement).toHaveBeenCalledTimes(1);
    expect(h.waits).toEqual([PURCHASE_SYNC_RETRY_DELAYS_MS[0]]);
    expect(h.openPaywall).not.toHaveBeenCalled();
  });

  it('falls back to the snapshot only when the fresh read fails', async () => {
    const entitled = harness([refused(), 'entry-1'], { snapshot: true, fresh: new Error('offline') });
    await expect(entitled.run).resolves.toBe('entry-1');
    expect(entitled.waits).toEqual([PURCHASE_SYNC_RETRY_DELAYS_MS[0]]);
    expect(entitled.openPaywall).not.toHaveBeenCalled();

    const refusal = refused();
    const unentitled = harness([refusal], { snapshot: false, fresh: new Error('offline') });
    await expect(unentitled.run).rejects.toBe(refusal);
    expect(unentitled.openPaywall).toHaveBeenCalledTimes(1);
  });

  // One round trip per admit attempt, not per wait. The refresh updates the provider's isPro, so
  // the later refusals' snapshot already carries its answer.
  it('asks RevenueCat once per attempt, and reads the snapshot at the refusals after it', async () => {
    const h = harness([refused(), refused(), refused(), 'entry-1']);
    await expect(h.run).resolves.toBe('entry-1');
    expect(h.refreshEntitlement).toHaveBeenCalledTimes(1);
    // Once inside the harness's fresh answer, then once at each later refusal.
    expect(h.isEntitled).toHaveBeenCalledTimes(3);
  });

  // Read at each refusal, never captured when the take started: the purchase can land on the
  // device while an earlier take is still in the drain, and one can lapse mid-wait.
  it('reads the entitlement at each refusal', async () => {
    let entitled = true;
    const h = harness([refused(), refused()], { snapshot: () => entitled });
    await Promise.resolve();
    entitled = false;
    await expect(h.run).rejects.toThrow('trial_exhausted');
    expect(h.waits).toEqual([PURCHASE_SYNC_RETRY_DELAYS_MS[0]]);
    expect(h.openPaywall).toHaveBeenCalledTimes(1);
  });

  it('rethrows any other failure untouched, mid-wait included, without asking RevenueCat', async () => {
    const network = new Error('Network request failed');
    const h = harness([refused(), network]);
    await expect(h.run).rejects.toBe(network);
    expect(h.openPaywall).not.toHaveBeenCalled();
    expect(h.waits).toEqual([PURCHASE_SYNC_RETRY_DELAYS_MS[0]]);

    const quota = fromPostgrestError({ message: 'daily_quota_exceeded', code: 'P0001' });
    const q = harness([quota]);
    await expect(q.run).rejects.toBe(quota);
    expect(q.refreshEntitlement).not.toHaveBeenCalled();
    expect(q.isEntitled).not.toHaveBeenCalled();
  });

  it('waits on real timers when no wait is injected', async () => {
    jest.useFakeTimers();
    try {
      const admit = jest.fn().mockRejectedValueOnce(refused()).mockResolvedValueOnce('entry-1');
      const run = admitWhilePurchaseSyncs(admit, {
        isEntitled: () => true,
        refreshEntitlement: async () => true,
        openPaywall: jest.fn(),
      });
      await jest.advanceTimersByTimeAsync(PURCHASE_SYNC_RETRY_DELAYS_MS[0] - 1);
      expect(admit).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(run).resolves.toBe('entry-1');
      expect(admit).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

// A take in the wait can be discarded: discardTranscription aborts the held worker's signal and
// then waits for the worker to let go before it deletes anything. A wait that ignored it would hold
// the discard for the rest of the schedule, then admit the take the user had just thrown away.
describe('admitWhilePurchaseSyncs, for a take discarded while it waits', () => {
  const entitled = () => ({
    isEntitled: jest.fn(() => true),
    refreshEntitlement: jest.fn(async () => true),
    openPaywall: jest.fn(),
  });

  /** Enough turns of the microtask queue for a settled promise's handlers to have run. */
  async function drainMicrotasks(): Promise<void> {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  }

  function settledFlag(run: Promise<unknown>): () => boolean {
    let settled = false;
    run.then(
      () => (settled = true),
      () => (settled = true),
    );
    return () => settled;
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('ends the wait the moment the take is discarded, and never admits it again', async () => {
    const refusal = refused();
    const admit = jest.fn(async () => {
      throw refusal;
    });
    const deps = entitled();
    const discard = new AbortController();
    const run = admitWhilePurchaseSyncs(admit, deps, discard.signal);
    const settled = settledFlag(run);
    await jest.advanceTimersByTimeAsync(PURCHASE_SYNC_RETRY_DELAYS_MS[0] / 2);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(settled()).toBe(false);

    discard.abort();
    // No clock movement: the wait ends on the abort, not on its timer.
    await drainMicrotasks();
    expect(settled()).toBe(true);
    const failure = await run.catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(PurchaseSyncCancelledError);
    expect((failure as PurchaseSyncCancelledError).cause).toBe(refusal);

    const total = PURCHASE_SYNC_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);
    await jest.advanceTimersByTimeAsync(total);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(deps.openPaywall).not.toHaveBeenCalled();
  });

  it('does not start a wait for a take discarded while its admit was in flight', async () => {
    const refusal = refused();
    let refuse: (e: unknown) => void = () => {};
    const admit = jest.fn(async (): Promise<string> => {
      throw refused();
    });
    admit.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { refuse = reject; }));
    const wait = jest.fn(async () => {});
    const discard = new AbortController();
    const run = admitWhilePurchaseSyncs(admit, { ...entitled(), wait }, discard.signal);

    discard.abort();
    refuse(refusal);
    const failure = await run.catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(PurchaseSyncCancelledError);
    expect((failure as PurchaseSyncCancelledError).cause).toBe(refusal);
    expect(wait).not.toHaveBeenCalled();
    expect(admit).toHaveBeenCalledTimes(1);
  });

  // The first refusal asks RevenueCat afresh, and that read has no timeout of its own. A discard
  // that waited on it would wait on RevenueCat, and one that let its answer through would open the
  // paywall for a take the user had just thrown away.
  it('stops waiting on RevenueCat the moment the take is discarded, and opens no paywall', async () => {
    const refusal = refused();
    const admit = jest.fn(async () => {
      throw refusal;
    });
    let answer: (entitled: boolean) => void = () => {};
    const deps = {
      ...entitled(),
      isEntitled: jest.fn(() => false),
      refreshEntitlement: jest.fn(() => new Promise<boolean>((resolve) => { answer = resolve; })),
    };
    const discard = new AbortController();
    const run = admitWhilePurchaseSyncs(admit, deps, discard.signal);
    const settled = settledFlag(run);
    await drainMicrotasks();
    expect(deps.refreshEntitlement).toHaveBeenCalledTimes(1);
    expect(settled()).toBe(false);

    discard.abort();
    // Neither the clock nor RevenueCat moves: the discard alone ends it.
    await drainMicrotasks();
    expect(settled()).toBe(true);
    const failure = await run.catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(PurchaseSyncCancelledError);
    expect((failure as PurchaseSyncCancelledError).cause).toBe(refusal);

    // RevenueCat answering later, that there is no entitlement, sells nothing.
    answer(false);
    await drainMicrotasks();
    expect(deps.openPaywall).not.toHaveBeenCalled();
    expect(admit).toHaveBeenCalledTimes(1);
  });

  // The admit in flight when the discard lands is the one cancellation cannot stop. Its refusal
  // is the last thing that happens to the take: not a RevenueCat read, not the paywall, not the
  // purchase copy, not another wait.
  it('ends a take discarded while its admit was in flight, whatever that refusal would have led to', async () => {
    const lastAdmit = PURCHASE_SYNC_RETRY_DELAYS_MS.length;
    const cases = [
      // The first admit, with no entitlement anywhere: the paywall.
      { refusalsBefore: 0, entitledAtLast: false },
      // A re-admit, the purchase having lapsed during the wait before it: the paywall.
      { refusalsBefore: 2, entitledAtLast: false },
      // The last admit of the schedule, still entitled: the purchase copy.
      { refusalsBefore: lastAdmit, entitledAtLast: true },
    ];
    for (const { refusalsBefore, entitledAtLast } of cases) {
      let isEntitledNow = refusalsBefore > 0;
      let refuse: (e: unknown) => void = () => {};
      const admit = jest.fn<Promise<string>, []>();
      for (let i = 0; i < refusalsBefore; i += 1) admit.mockRejectedValueOnce(refused());
      admit.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { refuse = reject; }));
      const deps = {
        isEntitled: jest.fn(() => isEntitledNow),
        refreshEntitlement: jest.fn(async () => isEntitledNow),
        openPaywall: jest.fn(),
        wait: jest.fn(async () => {}),
      };
      const discard = new AbortController();
      const run = admitWhilePurchaseSyncs(admit, deps, discard.signal);
      await drainMicrotasks();
      expect(admit).toHaveBeenCalledTimes(refusalsBefore + 1);
      const refreshesBefore = deps.refreshEntitlement.mock.calls.length;
      const readsBefore = deps.isEntitled.mock.calls.length;

      discard.abort();
      isEntitledNow = entitledAtLast;
      const refusal = refused();
      refuse(refusal);
      const failure = await run.catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(PurchaseSyncCancelledError);
      expect((failure as PurchaseSyncCancelledError).cause).toBe(refusal);
      expect(deps.refreshEntitlement).toHaveBeenCalledTimes(refreshesBefore);
      expect(deps.isEntitled).toHaveBeenCalledTimes(readsBefore);
      expect(deps.openPaywall).not.toHaveBeenCalled();
      expect(deps.wait).toHaveBeenCalledTimes(refusalsBefore);
      expect(admit).toHaveBeenCalledTimes(refusalsBefore + 1);
    }
  });

  // Cancellation only ever cuts a wait short. An admit that answers is the drain's to handle.
  it('leaves an admit that succeeds or fails otherwise alone, discarded or not', async () => {
    const discard = new AbortController();
    discard.abort();
    await expect(admitWhilePurchaseSyncs(async () => 'entry-1', entitled(), discard.signal)).resolves.toBe('entry-1');
    const network = new Error('Network request failed');
    await expect(
      admitWhilePurchaseSyncs(async () => Promise.reject(network), entitled(), discard.signal),
    ).rejects.toBe(network);
  });

  it('keeps the whole schedule for a take nobody discards', async () => {
    const admit = jest.fn(async () => {
      throw refused();
    });
    const discard = new AbortController();
    const run = admitWhilePurchaseSyncs(admit, entitled(), discard.signal);
    const settled = settledFlag(run);
    const total = PURCHASE_SYNC_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);

    await jest.advanceTimersByTimeAsync(total - 1);
    expect(settled()).toBe(false);
    expect(admit).toHaveBeenCalledTimes(PURCHASE_SYNC_RETRY_DELAYS_MS.length);
    await jest.advanceTimersByTimeAsync(1);
    await expect(run).rejects.toBeInstanceOf(PurchaseUnconfirmedError);
    expect(admit).toHaveBeenCalledTimes(PURCHASE_SYNC_RETRY_DELAYS_MS.length + 1);
  });

  it('hands an injected wait the signal, so a test double can honour it too', async () => {
    const wait = jest.fn(async () => {});
    const discard = new AbortController();
    const admit = jest.fn().mockRejectedValueOnce(refused()).mockResolvedValueOnce('entry-1');
    await expect(admitWhilePurchaseSyncs(admit, { ...entitled(), wait }, discard.signal)).resolves.toBe('entry-1');
    expect(wait).toHaveBeenCalledWith(PURCHASE_SYNC_RETRY_DELAYS_MS[0], discard.signal);
  });
});
