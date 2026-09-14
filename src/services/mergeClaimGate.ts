/**
 * The one lane every merge-claim actor has to be in (GOO-523).
 *
 * A pending merge claim is a single-use token in SecureStore, and three things act on it: the
 * sign-in that mints and redeems it, the bootstrap that finishes a deferred merge, and the
 * foreground retry that keeps a deferred merge from outliving its one-hour server TTL. Each is
 * safe alone. Together, unserialised, they destroy the thing they exist to protect:
 *
 *   - **Mid-sign-in destruction.** `nativeSignIn` persists the claim while still anonymous and
 *     only then switches sessions. The native Apple/Google sheet backgrounds the app in between,
 *     so a resume landing there is the ordinary path. A redeem from that resume runs as the
 *     minting account, gets `cannot_claim_self`, and clears the token the sign-in has not used
 *     yet.
 *
 *   - **Two redeemers of one token.** The sign-in redeems the token it holds in memory while a
 *     retry redeems the copy in storage. Whichever loses gets `claim_not_found`; if the sign-in
 *     loses, it reports a failure and tells the user the merge was deferred when it succeeded.
 *
 * So there is one gate, owned by `supabase/auth.ts` next to the claim. The sign-in holds it from
 * before it counts what would be stranded until its own redeem has settled. The bootstrap and the
 * foreground retry only ever TRY to take it, and skip when it is held: the holder owns the
 * outcome, and either reloads for it or leaves the token for the next attempt.
 *
 * **Hangs.** A holder is released only when its awaited work settles, never by a timer. A timer
 * that released a gate while the real call kept running would let a second actor start against
 * the same token — the race this exists to close. What is bounded is WAITING: a waiter gives up
 * after `waitMs`, and a timed-out waiter never takes the gate later. Keeping a holder's own work
 * bounded is the holder's job: `auth.ts` runs each network step under a deadline that settles it,
 * and keeps a request that was abandoned before it was sent from being sent afterwards.
 *
 * Pure, with no React Native or Supabase imports, so the semantics are pinned by unit tests.
 */

export type ClaimGateRelease = () => void;

export interface ClaimGateSnapshot {
  /** Distinct for every acquisition, so a wedge is reported once per holder, not once per check. */
  readonly holderId: number;
  readonly heldSinceMs: number;
}

export interface ClaimGate {
  /** Takes the gate now, or returns null when it is held. Test-and-set in one synchronous step. */
  tryAcquire(): ClaimGateRelease | null;
  /** Takes the gate, waiting at most `waitMs`. Resolves null on timeout. Never rejects. */
  acquire(waitMs: number): Promise<ClaimGateRelease | null>;
  /** The current holder, for wedge reporting. Never used to release anything. */
  snapshot(): ClaimGateSnapshot | null;
}

interface Waiter {
  grant: (release: ClaimGateRelease) => void;
  cancelTimeout: () => void;
}

export function createClaimGate(now: () => number = Date.now): ClaimGate {
  let holder: { id: number; since: number } | null = null;
  let nextId = 1;
  // FIFO. Invariant: non-empty only while `holder` is set, because a free gate is taken
  // synchronously rather than queued.
  const waiters: Waiter[] = [];

  const take = (): ClaimGateRelease => {
    holder = { id: nextId++, since: now() };
    let done = false;
    return () => {
      // Idempotent through `done` alone. A second call from the same holder must not release a
      // gate that has since been handed to someone else.
      if (done) return;
      done = true;
      const next = waiters.shift();
      if (next) {
        // Handed over synchronously: there is no tick in which the gate reads free, so no
        // `tryAcquire` can slip in between this holder and the waiter that was promised it.
        next.cancelTimeout();
        next.grant(take());
        return;
      }
      holder = null;
    };
  };

  return {
    tryAcquire: () => (holder ? null : take()),

    acquire: (waitMs) => {
      // Taken before returning, not after a microtask, so a `tryAcquire` in the same tick already
      // sees the gate held.
      if (!holder) return Promise.resolve(take());
      if (waitMs <= 0) return Promise.resolve(null);
      return new Promise<ClaimGateRelease | null>((resolve) => {
        const waiter: Waiter = {
          grant: resolve,
          cancelTimeout: () => clearTimeout(timer),
        };
        const timer = setTimeout(() => {
          // Leaves the queue, so a release after this never grants a caller that has already
          // been told it did not get the gate.
          waiters.splice(waiters.indexOf(waiter), 1);
          resolve(null);
        }, waitMs);
        waiters.push(waiter);
      });
    },

    snapshot: () => (holder ? { holderId: holder.id, heldSinceMs: holder.since } : null),
  };
}
