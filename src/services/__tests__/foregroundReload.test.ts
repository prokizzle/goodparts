import { createForegroundReload } from '../foregroundReload';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('createForegroundReload', () => {
  it('reloads when the last load failed', async () => {
    const reload = jest.fn(async () => true);
    const retry = createForegroundReload({ shouldReload: () => true, reload });

    await expect(retry()).resolves.toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is no failure to recover from', async () => {
    const reload = jest.fn(async () => true);
    const retry = createForegroundReload({ shouldReload: () => false, reload });

    await expect(retry()).resolves.toBe(false);

    // The overwhelmingly common case: every foreground of a healthy app. It must cost one
    // synchronous store read, not a six-query refresh on every resume.
    expect(reload).not.toHaveBeenCalled();
  });

  it('reads shouldReload at call time, not at construction', async () => {
    let failed = false;
    const reload = jest.fn(async () => true);
    const retry = createForegroundReload({ shouldReload: () => failed, reload });

    await retry();
    expect(reload).not.toHaveBeenCalled();

    // The load fails while the app is backgrounded; the next resume must see that.
    failed = true;
    await retry();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('collapses overlapping attempts into one reload', async () => {
    const gate = deferred<boolean>();
    const reload = jest.fn(() => gate.promise);
    const retry = createForegroundReload({ shouldReload: () => true, reload });

    const a = retry();
    const b = retry();

    // 'active' fires repeatedly — backgrounding and resuming, a notification, a share sheet.
    // Without the guard each one starts its own six-query refresh against the same store.
    expect(reload).toHaveBeenCalledTimes(1);

    gate.resolve(true);
    await expect(Promise.all([a, b])).resolves.toEqual([true, true]);
  });

  it('allows a fresh attempt once the previous one settled', async () => {
    const reload = jest.fn(async () => false);
    const retry = createForegroundReload({ shouldReload: () => true, reload });

    await retry();
    await retry();

    // Single-flight, not once-only: a reload that failed this foreground is retried on the
    // next one.
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reports not-reloaded when the load resolves unsuccessfully', async () => {
    // loadAll resolves whether or not it worked, recording failure as `error` in the store,
    // so success cannot be read from the promise settling.
    const retry = createForegroundReload({ shouldReload: () => true, reload: async () => false });
    await expect(retry()).resolves.toBe(false);
  });

  it('resolves false when the reload throws SYNCHRONOUSLY, before returning a promise', async () => {
    // reload is invoked synchronously so a same-tick second call finds the guard set. That
    // means a throw can arrive before there is any promise to reject, which a .catch() on the
    // result would never see — it would propagate straight out of the AppState handler.
    const reload = jest.fn(() => {
      throw new Error('store not ready');
    });
    const retry = createForegroundReload({ shouldReload: () => true, reload });

    await expect(retry()).resolves.toBe(false);
    // And the guard is released, so the next foreground still gets a turn.
    await expect(retry()).resolves.toBe(false);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('resolves false and never rejects when the reload throws', async () => {
    const retry = createForegroundReload({
      shouldReload: () => true,
      reload: async () => {
        throw new Error('boom');
      },
    });

    // Runs from an AppState listener, where a rejection is an unhandled promise.
    await expect(retry()).resolves.toBe(false);
  });

  it('answers the caller within the budget when the reload hangs', async () => {
    jest.useFakeTimers();
    try {
      const reload = jest.fn(() => new Promise<boolean>(() => {})); // never settles
      const retry = createForegroundReload({ shouldReload: () => true, reload }, 30_000);

      const first = retry();
      jest.advanceTimersByTime(30_000);

      // The caller is an AppState handler; it must never be left awaiting a hung request.
      await expect(first).resolves.toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('bounds a caller that joins an already-hung reload', async () => {
    jest.useFakeTimers();
    try {
      const reload = jest.fn(() => new Promise<boolean>(() => {})); // never settles
      const retry = createForegroundReload({ shouldReload: () => true, reload }, 30_000);

      const first = retry();
      jest.advanceTimersByTime(30_000);
      await expect(first).resolves.toBe(false);

      // The guard still holds the raw, unbounded promise. Handing that back directly would
      // let this caller inherit the hung request and wait forever, silently ignoring the
      // budget — worst right after a suspend, when the socket is most likely already dead.
      const second = retry();
      jest.advanceTimersByTime(30_000);
      await expect(second).resolves.toBe(false);

      // Still only one reload: bounding the caller must not start another.
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not start a second reload while the first is still running', async () => {
    jest.useFakeTimers();
    try {
      const gate = deferred<boolean>();
      const reload = jest.fn(() => gate.promise);
      const retry = createForegroundReload({ shouldReload: () => true, reload }, 30_000);

      const first = retry();
      jest.advanceTimersByTime(30_000);
      await expect(first).resolves.toBe(false); // timed out, but the reload is still in flight

      // Releasing the guard at the timeout would let this start a SECOND load against the
      // same store; a late first response would then overwrite the newer data and clear
      // isLoading out from under it. loadAll has no cancellation, so not starting the second
      // one is the only defence available here.
      void retry();
      expect(reload).toHaveBeenCalledTimes(1);

      // Once the first genuinely settles the guard releases, and a later foreground works.
      gate.resolve(true);
      await gate.promise;
      await Promise.resolve();
      await expect(retry()).resolves.toBe(true);
      expect(reload).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('cancels the timeout when the reload settles first', async () => {
    jest.useFakeTimers();
    try {
      const retry = createForegroundReload({ shouldReload: () => true, reload: async () => true }, 30_000);

      await expect(retry()).resolves.toBe(true);

      // Promise.race leaves the loser's timer scheduled, so every fast foreground would pile
      // up a 30s callback — and keep the JS runtime alive under Jest. Cleared on settle, the
      // same way the store's withStoreTimeout does it.
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
