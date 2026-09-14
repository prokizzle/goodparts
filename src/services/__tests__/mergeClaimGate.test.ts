import { createClaimGate } from '../mergeClaimGate';

describe('createClaimGate', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('lets exactly one caller take a free gate in the same tick', () => {
    const gate = createClaimGate();

    expect(gate.tryAcquire()).toEqual(expect.any(Function));
    // A resume and a bootstrap landing together must not both reach the token.
    expect(gate.tryAcquire()).toBeNull();
  });

  it('takes a free gate synchronously when acquiring, before the promise is awaited', async () => {
    const gate = createClaimGate();

    const pending = gate.acquire(1000);
    // The sign-in has not awaited yet, but a foreground retry in the same tick must already
    // see the gate held.
    expect(gate.tryAcquire()).toBeNull();
    await expect(pending).resolves.toEqual(expect.any(Function));
  });

  it('frees the gate on release', () => {
    const gate = createClaimGate();
    const release = gate.tryAcquire();

    release!();

    expect(gate.tryAcquire()).not.toBeNull();
  });

  it('ignores a repeated release from a holder whose gate has moved on', () => {
    const gate = createClaimGate();
    const releaseA = gate.tryAcquire()!;
    releaseA();
    const releaseB = gate.tryAcquire();
    expect(releaseB).not.toBeNull();

    // A late second call from A must not free B's gate out from under it.
    releaseA();
    releaseA();

    expect(gate.tryAcquire()).toBeNull();
  });

  it('hands the gate to a waiter synchronously, with no tick in which it reads free', async () => {
    const gate = createClaimGate();
    const release = gate.tryAcquire()!;
    const waiting = gate.acquire(5000);

    release();

    // Before the waiter's promise has even been awaited, a retry still finds it held.
    expect(gate.tryAcquire()).toBeNull();
    const granted = await waiting;
    expect(granted).toEqual(expect.any(Function));
    // The waiter's timeout was cancelled rather than left to fire later.
    expect(jest.getTimerCount()).toBe(0);

    granted!();
    expect(gate.tryAcquire()).not.toBeNull();
  });

  it('serves waiters in the order they arrived', async () => {
    const gate = createClaimGate();
    const release = gate.tryAcquire()!;
    const order: string[] = [];
    const first = gate.acquire(5000).then((r) => {
      order.push('first');
      return r;
    });
    const second = gate.acquire(5000).then((r) => {
      order.push('second');
      return r;
    });

    release();
    const releaseFirst = await first;
    expect(order).toEqual(['first']);

    releaseFirst!();
    await second;
    expect(order).toEqual(['first', 'second']);
  });

  it('gives up on a waiter at its deadline, and never grants it afterwards', async () => {
    const gate = createClaimGate();
    const release = gate.tryAcquire()!;
    const waiting = gate.acquire(1000);

    jest.advanceTimersByTime(1000);
    await expect(waiting).resolves.toBeNull();
    // Timing out a waiter does not touch the holder: the work it is doing has not settled.
    expect(gate.tryAcquire()).toBeNull();

    release();
    // The expired waiter was told it did not get the gate, so the gate must now be free rather
    // than handed to a caller who has already gone away.
    expect(gate.tryAcquire()).not.toBeNull();
  });

  it('refuses immediately without a timer when asked to wait for zero', async () => {
    const gate = createClaimGate();
    gate.tryAcquire();

    await expect(gate.acquire(0)).resolves.toBeNull();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('reports the holder and when it took the gate, distinct per acquisition', async () => {
    let clock = 100;
    const gate = createClaimGate(() => clock);
    expect(gate.snapshot()).toBeNull();

    const release = gate.tryAcquire()!;
    const first = gate.snapshot();
    expect(first).toEqual({ holderId: expect.any(Number), heldSinceMs: 100 });

    const waiting = gate.acquire(5000);
    clock = 250;
    release();
    await waiting;

    const second = gate.snapshot();
    expect(second).toEqual({ holderId: expect.any(Number), heldSinceMs: 250 });
    // A new holder is a new wedge candidate, even when the gate never read free in between.
    expect(second!.holderId).not.toBe(first!.holderId);
  });

  it('uses the wall clock by default', () => {
    jest.setSystemTime(12_345);
    const gate = createClaimGate();
    gate.tryAcquire();
    expect(gate.snapshot()!.heldSinceMs).toBe(12_345);
  });
});
