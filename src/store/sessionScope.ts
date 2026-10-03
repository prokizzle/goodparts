/**
 * Scoping a store write to the session that asked for it.
 *
 * Every async store action has the same shape: read the current session, start a fetch, then
 * write what comes back. Nothing between those steps re-checks that the session is still the
 * one the fetch was issued for. Sign out, or switch accounts, while a fetch is in flight and
 * the OLD session's rows land in the store under the NEW session — one account's entries,
 * parts, mentions and insights showing up in another's journal (GOO-556).
 *
 * The store's session identity moves at the auth swap itself: the store subscribes to
 * `onAuthStateChange`, which auth-js notifies before the call that changed the session returns
 * (see `./authSessionSync`).
 *
 * Identity is the uid AND an epoch that the store advances on every session transition. The
 * uid alone cannot tell A -> B -> A from "nothing happened": the Supabase loaders call
 * `requireSupabaseSession()` inside their own awaits, so a request captured under A can go out
 * under B and resolve after the user is back on A, where a uid comparison accepts B's rows.
 * The epoch has exactly one writer — the store's session transitions — which is what an
 * earlier generation counter lacked: it was marked from several places, and each owner could
 * close a window that belonged to another.
 *
 * A scope is captured BEFORE the fetch starts and consulted after it resolves. It is
 * deliberately not a cancellation: the fetch still runs to completion, and the result is
 * simply not written. Discarding is the whole point — the data belongs to a session that is
 * gone, so there is nowhere correct to put it.
 */

export interface SessionIdentity {
  readonly uid: string | null;
  /** Advanced by the store on every session transition. Compared, never interpreted. */
  readonly epoch: number;
}

export interface SessionScope {
  /** The uid this scope was captured for. `null` means "captured while signed out". */
  readonly uid: string | null;
  /** True while the store is still on the session this scope was captured for. */
  isCurrent: () => boolean;
  /**
   * Runs `apply` only while the session is current, and reports whether it ran.
   *
   * The boolean matters at call sites that do more than one thing on success — a caller that
   * writes and then navigates, or writes and then fires a follow-up fetch, must skip the rest
   * too rather than act on a write that never happened.
   */
  write: (apply: () => void) => boolean;
}

/**
 * The uid an owner-scoped RPC is allowed to name from this session.
 *
 * An omitted pin adopts the uid captured with the request. An explicit `null` remains a pin:
 * collapsing it before the comparison would let a caller that captured signed-out state send a
 * write for a later account (GOO-556).
 */
export function expectedUidForSession(
  sessionUid: string | null,
  expectedUid?: string | null,
): string | null {
  if (expectedUid !== undefined && sessionUid !== expectedUid) throw new Error('session_mismatch');
  return expectedUid ?? sessionUid;
}

/**
 * Captures the current session.
 *
 * Takes a reader rather than a value so the comparison is always against the store's identity
 * *now*, not against a snapshot taken at the same moment as the capture — the two differ
 * precisely in the case this exists to catch.
 */
export function captureSession(readIdentity: () => SessionIdentity): SessionScope {
  const { uid, epoch } = readIdentity();
  const isCurrent = () => {
    const now = readIdentity();
    return now.uid === uid && now.epoch === epoch;
  };
  return {
    uid,
    isCurrent,
    write: (apply) => {
      if (!isCurrent()) return false;
      apply();
      return true;
    },
  };
}
