/**
 * Which attempt at a single-flight operation is still allowed to take effect.
 *
 * The bootstrap deadline (GOO-529) made this necessary. `withStoreTimeout` cannot cancel the
 * promise it wraps, so a timed-out auth bootstrap keeps running; the store meanwhile offers
 * Retry, which starts another. Two things then go wrong without a fence, and neither is fixed
 * by ignoring the abandoned promise's RESULT:
 *
 * - The store subscribes to `onAuthStateChange` and ADOPTS whatever session appears
 *   (authSessionSync.ts), and auth-js notifies subscribers before `signInAnonymously` returns.
 *   So a superseded attempt that reaches the sign-in mints an account the store takes on,
 *   whether or not anyone is awaiting it — an orphaned anonymous user, or the wrong uid
 *   adopted over the one the retry established. Only refusing to MINT prevents that.
 * - A hung attempt holds the module-level in-flight promise forever, so a retry that joins it
 *   simply re-arms the deadline over dead work. Superseding has to release that slot too.
 *
 * Kept as a pure counter, separate from the two `config.ts` modules, because those are the
 * supabase-js and firebase boundaries and are excluded from the coverage gate — the same split
 * as `sessionRead.ts`, `authSessionSync.ts` and `bootstrapSessionCheck.ts`, which hold the
 * decisions so they can be tested without those SDKs in the test environment. Shared by both
 * auth paths rather than living under either.
 */
export class SupersededAttemptError extends Error {
  constructor(what: string) {
    super(`${what} superseded`);
    this.name = 'SupersededAttemptError';
  }
}

export interface AttemptFence {
  /** Claims the newest attempt, superseding any earlier one. */
  begin: () => number;
  /** Whether `attempt` is still the newest — checked before any irreversible step. */
  isCurrent: (attempt: number) => boolean;
  /** Supersedes whatever is in flight without claiming a new attempt. */
  abandon: () => void;
}

export function createAttemptFence(): AttemptFence {
  let current = 0;
  return {
    begin: () => ++current,
    isCurrent: (attempt) => attempt === current,
    abandon: () => { current++; },
  };
}
