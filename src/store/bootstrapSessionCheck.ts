/**
 * Whether a Supabase bootstrap must restart after `ensureSupabaseAuth()` returns.
 *
 * The auth subscription moves the store's session at the swap itself, which can
 * outpace a bootstrap that captured epoch/uid before the auth read. Without this
 * check, a bootstrap that read a persisted session and then lost it to a sign-out
 * would reinstate the gone account — or an A -> B -> A switch would look unchanged
 * by uid alone (GOO-556).
 */

export interface BootstrapAuthSnapshot {
  epochBeforeAuth: number;
  uidBeforeAuth: string | null;
  epochAfterAuth: number;
  /** Store uid after the auth read — the subscription may have already adopted. */
  storeUidAfterAuth: string | null;
  /** Uid returned by ensureSupabaseAuth(). */
  authReadUid: string;
}

export function isStaleBootstrapAfterAuthRead(snapshot: BootstrapAuthSnapshot): boolean {
  const epochMoves = snapshot.epochAfterAuth - snapshot.epochBeforeAuth;
  if (epochMoves === 0) return false;

  const ownFirstSignIn =
    epochMoves === 1 &&
    snapshot.uidBeforeAuth === null &&
    snapshot.storeUidAfterAuth === snapshot.authReadUid;

  return !ownFirstSignIn;
}
