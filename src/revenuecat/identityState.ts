/**
 * The pure identity guards around RevenueCat's serialized SDK operations.
 *
 * `provider.tsx` intentionally owns the queue and all SDK effects. These predicates only
 * name the two invariants each queued operation must check: an auth session has not changed,
 * and the SDK customer matches that session. Keeping them covered prevents the purchase,
 * restore, and customer-info paths from drifting on either boundary.
 */

export interface RevenueCatSessionIdentity {
  uid: string | null;
  sessionEpoch: number;
}

export interface RevenueCatSdkIdentity {
  desiredUid: string | null;
  identifiedUid: string | null;
  logoutComplete: boolean;
}

/** Whether the account and its monotonic auth session still match the request. */
export function hasCurrentRevenueCatSession(
  requested: RevenueCatSessionIdentity,
  current: RevenueCatSessionIdentity,
): boolean {
  return current.uid === requested.uid && current.sessionEpoch === requested.sessionEpoch;
}

/**
 * Whether the RevenueCat SDK has reached the identity the journal session requires.
 *
 * A signed-in journal user needs both SDK references to point at their uid. An anonymous
 * session needs the opposite: no desired customer and proof that the prior SDK customer was
 * logged out. This is the check immediately before an irreversible store purchase.
 */
export function hasReadyRevenueCatIdentity(
  session: Pick<RevenueCatSessionIdentity, 'uid'>,
  identity: RevenueCatSdkIdentity,
): boolean {
  return session.uid
    ? identity.desiredUid === session.uid && identity.identifiedUid === session.uid
    : identity.desiredUid === null && identity.logoutComplete;
}
