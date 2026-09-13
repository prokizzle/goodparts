/**
 * Refuses a sign-in that would strand the journal written before signing in.
 *
 * Anonymous sessions are not throwaway here: the anonymous uid OWNS the user's
 * entries, parts and people, and RLS scopes every row to it. Signing in has two
 * very different outcomes:
 *
 *   - a NEW account: `linkIdentity` upgrades the SAME uid in place, so the data
 *     is still the caller's and nothing moves;
 *   - an EXISTING account: linking fails ("identity already linked"), the client
 *     authenticates as the other uid instead, and every anonymous row is left
 *     behind — reachable by nobody, because no session will ever carry that uid
 *     again.
 *
 * The second case is GOO-354, and `supabase/auth.ts` used to take it on the
 * stated assumption that the "throwaway anon is empty". It frequently is not.
 *
 * Merging the two accounts is the real fix and is a feature of its own (sixteen
 * user-owned tables, `unique (user_id, canonical_name)` on parts and persons,
 * and three tables keyed one row per user). Until that exists, this module
 * stops the silent loss: if the anonymous session holds anything, the sign-in is
 * refused and explained rather than quietly discarding it.
 */

/** Thrown instead of switching sessions when anonymous data would be stranded. */
export class AnonymousDataWouldBeLostError extends Error {
  /** Entries counted on the anonymous session, or null when it could not be read. */
  readonly entryCount: number | null;
  /**
   * Recordings queued or failed on this device with no entry row yet, or null when
   * the durable queue could not be read at all.
   */
  readonly pendingTakeCount: number | null;

  constructor(entryCount: number | null, pendingTakeCount: number | null) {
    super('Signing in would leave this device’s entries behind');
    this.name = 'AnonymousDataWouldBeLostError';
    this.entryCount = entryCount;
    this.pendingTakeCount = pendingTakeCount;
  }
}

/**
 * Whether signing in to an ALREADY-EXISTING account must be refused.
 *
 * An unknown count (`null` — the query failed) blocks too, and that asymmetry is
 * deliberate: refusing a sign-in that would have been safe costs the user one
 * confusing dialog, while allowing one that was not costs them their journal,
 * permanently and silently. The only safe default is to stop when we cannot
 * prove there is nothing to lose.
 */
export function shouldBlockExistingAccountSignIn(
  entryCount: number | null,
  pendingTakeCount: number | null,
): boolean {
  // A queued take is not yet an entry row, so the server count cannot see it — and
  // it is MORE fragile than one, not less. Its WAV is on disk and its job carries
  // the uid that recorded it, so after a session switch `isDrainableBy` rejects it
  // and the drain parks it forever: a recording that exists, cannot transcribe, and
  // belongs to nobody. Counting only `entries` would have waved exactly that case
  // through.
  // null on either side means "could not be read", which is not the same as zero.
  // The durable queue degrades to an empty list on a storage or parse failure, so a
  // length alone cannot tell an empty device from an unreadable one.
  if (pendingTakeCount === null) return true;
  if (pendingTakeCount > 0) return true;
  if (entryCount === null) return true;
  return entryCount > 0;
}

/** What the sign-in screen shows when the guard fires. */
export interface AnonymousDataWarning {
  title: string;
  message: string;
}

/**
 * Copy for the refusal.
 *
 * Leads with the reassurance, because the user just tapped Sign in and got
 * stopped: the first thing they need to know is that their writing is still
 * there. The unknown-count wording avoids naming a number we could not read
 * rather than guessing at one.
 */
export function anonymousDataWarning(
  entryCount: number | null,
  pendingTakeCount: number | null,
): AnonymousDataWarning {
  // A take still being transcribed is described as an entry on purpose. To the user
  // it is the thing they just recorded; "queued transcription job" is our word for
  // it, not theirs.
  const known =
    entryCount === null || pendingTakeCount === null ? null : entryCount + pendingTakeCount;
  const subject =
    known === null
      ? 'Entries saved on this device are'
      : known === 1
        ? '1 entry saved on this device is'
        : `${known} entries saved on this device are`;
  return {
    title: 'Your entries are still here',
    message:
      `${subject} not part of an account yet, and signing in to an existing account ` +
      'would leave them behind. Nothing has been lost. Keep journaling on this device, ' +
      'and sign in on the account these entries already belong to.',
  };
}

/**
 * Thrown when the sign-in succeeded but the journal has not moved yet.
 *
 * This is a genuinely different outcome from both success and failure, and it is
 * the one worth being careful about. The session has already switched, so the
 * user IS signed in to the right account — but their earlier entries are still
 * owned by the anonymous account and therefore invisible. Nothing is lost: the
 * claim is unconsumed, the anonymous account is intact, and the token is kept so
 * the merge can be retried. Saying "sign-in failed" here would be false, and
 * saying nothing would leave the user staring at a journal that looks emptied.
 */
export class AnonymousDataMergeDeferredError extends Error {
  constructor() {
    super('Signed in, but this device’s entries have not moved yet');
    this.name = 'AnonymousDataMergeDeferredError';
  }
}

/** What the sign-in screen shows when the merge could not finish. */
export function mergeDeferredWarning(): AnonymousDataWarning {
  return {
    title: 'You are signed in',
    message:
      'Your earlier entries from this device have not moved across yet, so they are ' +
      'not in your journal right now. Nothing has been lost. We will keep trying, and ' +
      'they will appear once it succeeds.',
  };
}

/**
 * Whether a merge claim left pending by an earlier sign-in may be redeemed by THIS session.
 *
 * The claim token itself names only the anonymous SOURCE account; nothing in it says where the
 * journal should go. So once a sign-in to B has minted it, a later session could redeem it into
 * a different account entirely: B's own redemption is refused with session_mismatch because the
 * session has already moved on to C, the token stays pending, and C's next bootstrap redeems it
 * — naming C, which matches C's session, so the server allows it and A's journal lands in C
 * (GOO-557).
 *
 * The sign-in now records the destination next to the token as soon as the switch succeeds.
 * A pending claim is redeemed only by that destination; any other session holds it untouched,
 * for the account it belongs to. A claim with no recorded destination predates this, or its
 * destination write did not land, and keeps the previous behaviour rather than being stranded.
 */
export function pendingClaimDecision(
  storedDestinationUid: string | null,
  currentUid: string | null,
): 'redeem' | 'hold' {
  if (storedDestinationUid === null) return 'redeem';
  return storedDestinationUid === currentUid ? 'redeem' : 'hold';
}
