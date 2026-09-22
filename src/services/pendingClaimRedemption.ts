/**
 * Whether a merge claim left pending by an earlier sign-in may be redeemed by THIS session.
 *
 * The claim token itself names only the anonymous source account. A recorded destination names
 * the permanent account allowed to receive it; a missing destination must be held because a
 * keychain read failure is not proof that no destination was stored.
 */
export type PendingClaimDecision = 'redeem' | 'hold' | 'hold-unknown' | 'redeem-if-permanent';

/** The destination value for a claim minted before its sign-in switch completed. */
export const UNBOUND_CLAIM_DESTINATION = 'unbound';

export function pendingClaimDecision(
  storedDestinationUid: string | null,
  currentUid: string,
): PendingClaimDecision {
  if (storedDestinationUid === null) return 'hold-unknown';
  if (storedDestinationUid === UNBOUND_CLAIM_DESTINATION) return 'redeem-if-permanent';
  return storedDestinationUid === currentUid ? 'redeem' : 'hold';
}

/** The fields of an auth user the permanence check reads. */
export interface SessionUserLike {
  readonly id: string;
  readonly is_anonymous?: boolean;
}

/** Whether the live session is a permanent account with the expected uid. */
export function isPermanentSessionUserFor(
  user: SessionUserLike | null,
  expectedUid: string,
): boolean {
  return user !== null && user.id === expectedUid && user.is_anonymous === false;
}

export type PendingClaimVerdict =
  | 'redeem'
  /** Redeem, and first record the proven account as the claim's destination. */
  | 'redeem-and-bind'
  | 'hold-destination'
  | 'hold-unknown'
  | 'hold-not-permanent';

/**
 * Resolves a pending claim's redemption policy, including the permanence proof required for an
 * unbound claim. A failed live-session read proves nothing, so it holds the claim.
 */
export async function pendingClaimVerdict(
  storedDestinationUid: string | null,
  expectedUid: string,
  readLiveUser: () => Promise<SessionUserLike | null>,
): Promise<PendingClaimVerdict> {
  const decision = pendingClaimDecision(storedDestinationUid, expectedUid);
  if (decision === 'hold') return 'hold-destination';
  if (decision === 'hold-unknown') return 'hold-unknown';
  if (decision === 'redeem') return 'redeem';
  let live: SessionUserLike | null;
  try {
    live = await readLiveUser();
  } catch {
    return 'hold-not-permanent';
  }
  return isPermanentSessionUserFor(live, expectedUid) ? 'redeem-and-bind' : 'hold-not-permanent';
}
