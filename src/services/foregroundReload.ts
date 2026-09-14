/**
 * Retrying a journal load that failed, on the next return to the foreground.
 *
 * `loadAll` swallows its own errors: it records the failure as `error` in the store, leaves
 * the lists empty, and resolves. Nothing then retries until the next COLD launch, because
 * `initialize()` is the only other caller and the root layout mounts it once. So a load that
 * failed — a dropped connection, a captive portal, a minute of no signal — leaves the journal
 * empty or stale for as long as the app stays resident, which on a phone is days.
 *
 * The same root layout already re-runs `syncPushTokenToServer` on every `active`. This is the
 * same idea applied to the thing the user actually looks at.
 *
 * This module started as a foreground retry of a pending MERGE claim too (#360). Review found
 * that a retry here could only serialise its own calls while `nativeSignIn` redeemed the same
 * single-use token directly, so the claim half was taken out. It now lives in
 * `mergeClaimRetry.ts`, behind the claim gate in `supabase/auth.ts` that every redeemer shares
 * (GOO-523). This one still matters after a merge: a reload that fails there leaves `error` set,
 * and this is what retries it.
 */

export interface ForegroundReloadDeps {
  /**
   * True when a reload is worth attempting: the last load failed and there is a session to
   * load for. Read at call time, since both change while the app is backgrounded.
   */
  shouldReload: () => boolean;
  /**
   * Runs the reload. Resolves whether it actually landed, which cannot be read from the
   * promise — `loadAll` resolves on failure too, recording it as `error` in the store.
   */
  reload: () => Promise<boolean>;
}

/**
 * Builds a single-flight foreground reload. Returns whether the journal was refreshed by
 * this attempt.
 *
 * Never rejects, and never stays pending: the caller is an AppState listener, where a
 * rejection is an unhandled promise and a hang is worse than a failure. `loadAll` has no
 * timeout of its own, so a request left open on a flaky network would otherwise keep the
 * in-flight guard set for the life of the process and disable every later attempt — the
 * quiet kind of broken, where the feature looks present and does nothing.
 */
export function createForegroundReload(
  deps: ForegroundReloadDeps,
  timeoutMs = 30_000,
): () => Promise<boolean> {
  let inFlight: Promise<boolean> | null = null;

  /**
   * Bounds what the CALLER waits for, without touching how long the reload itself runs.
   *
   * Applied to every return, not just the one that starts a reload. Handing back the raw
   * `inFlight` promise let a later foreground inherit an already-hung request and wait on it
   * forever, quietly ignoring the budget — worst after the app has been suspended, which is
   * exactly when a socket is most likely to be dead.
   */
  const bounded = (p: Promise<boolean>): Promise<boolean> =>
    // Not Promise.race: the loser's timer is never cancelled, so every fast reload would
    // leave a 30s callback scheduled and repeated foregrounds would accumulate them. Same
    // shape as the store's own withStoreTimeout — clear the timer when the promise settles.
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      // No rejection arm, because `p` is always `real`, which has already absorbed both the
      // synchronous and asynchronous failure paths into `false` before this sees it. A
      // handler here would be unreachable, and an unreachable branch under a 100% coverage
      // gate is a test written to satisfy the gate rather than to prove anything.
      void p.then((v) => {
        clearTimeout(timer);
        resolve(v);
      });
    });

  return () => {
    if (inFlight) return bounded(inFlight);
    if (!deps.shouldReload()) return Promise.resolve(false);

    // The guard tracks the REAL reload; the timeout only bounds what the caller is told.
    //
    // Racing the guard itself was wrong. `loadAll` has no cancellation, so it keeps running
    // past the timeout with `isLoading` still set, and releasing the guard at 30s let the next
    // foreground start a SECOND six-query load while the first was still in flight. The store
    // now drops the data from a load a newer one has overtaken (`store/loadSequence.ts`,
    // GOO-523), so the overlap no longer puts older rows on screen, but it still doubles the
    // traffic on the flaky connection that made the first load slow.
    //
    // So `inFlight` is released only when the reload genuinely settles. The cost is that a
    // request which never settles at all disables later attempts; accepted, because a promise
    // that never settles means something beneath supabase-js has failed in a way this cannot
    // repair.
    // Invoked synchronously, not deferred through a microtask, so a second call in the same
    // tick finds the guard already set rather than racing to start its own reload.
    let started: Promise<boolean>;
    try {
      started = Promise.resolve(deps.reload());
    } catch {
      started = Promise.resolve(false); // a synchronous throw is still just "did not reload"
    }
    const real = started.catch(() => false).finally(() => {
      inFlight = null;
    });
    inFlight = real;

    return bounded(real);
  };
}
