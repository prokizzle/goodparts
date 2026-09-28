/**
 * What the store must do when Supabase reports an auth state change.
 *
 * This is the fix for the root cause behind GOO-556, not another guard around it. The store's
 * `uid` used to change only when `initialize()` ran, which on the sign-in path is AFTER
 * `signInWithIdToken` has swapped the session and redeemed a merge claim. For that whole
 * stretch, requests went out under the new account while the store still reported the old
 * one, and every session guard had to reason about a uid it knew was stale.
 *
 * auth-js notifies `onAuthStateChange` subscribers BEFORE the call that changed the session
 * returns — `_saveSession` then an awaited `SIGNED_IN` in `signInWithIdToken` and
 * `signInAnonymously`, and an awaited `SIGNED_OUT` at the end of `_removeSession`, which
 * `signOut` runs even when the server rejects the revoke. Subscribing moves the store's uid at
 * the swap itself, so a scope never has to reason about a uid it knows is stale. Scopes also
 * compare an epoch the store advances on each transition, for A -> B -> A (see sessionScope.ts).
 *
 * Pure so the decision is tested without supabase-js in the test environment.
 */

export type AuthSessionTransition =
  /** Same account (TOKEN_REFRESHED, USER_UPDATED after linkIdentity, a matching INITIAL_SESSION). */
  | { kind: 'none' }
  /**
   * A session for a different account than the store holds. `clear` is false only when the
   * store held no account at all — the first anonymous sign-in at launch — where there is
   * nothing to discard, and clearing would drop pending transcription cards being restored.
   */
  | { kind: 'adopt'; uid: string; clear: boolean; isAnonymous: boolean; aliasPrevious: boolean }
  | { kind: 'update-anonymous'; isAnonymous: boolean }
  /** The session is gone and the store still holds an account. */
  | { kind: 'signed-out' };

export function authSessionTransition(
  storeUid: string | null,
  sessionUserId: string | null,
  /** The auth-js event name. Only `SIGNED_OUT` is treated specially. */
  event: string,
  storeIsAnonymous = false,
  sessionIsAnonymous = false,
): AuthSessionTransition {
  // A sign-out is always a transition, even when the store already holds no account. At launch
  // the store is still null while a bootstrap reads a persisted session; if SIGNED_OUT arrives
  // then, comparing uids sees null -> null and records nothing, so the bootstrap's read of the
  // now-gone session would look current and reinstate it (GOO-556).
  if (event === 'SIGNED_OUT') return { kind: 'signed-out' };
  if (sessionUserId === storeUid) {
    return storeIsAnonymous === sessionIsAnonymous
      ? { kind: 'none' }
      : { kind: 'update-anonymous', isAnonymous: sessionIsAnonymous };
  }
  if (sessionUserId === null) return { kind: 'signed-out' };
  return {
    kind: 'adopt',
    uid: sessionUserId,
    clear: storeUid !== null,
    isAnonymous: sessionIsAnonymous,
    aliasPrevious: (storeUid === null && sessionIsAnonymous) || (storeIsAnonymous && !sessionIsAnonymous),
  };
}
