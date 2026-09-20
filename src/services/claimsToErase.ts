// Which pending merge claims name data that belongs to the account being deleted (GOO-580).
//
// A claim binds an anonymous source account to a destination, and only the device records the
// destination — the server's claim row carries anon_user_id alone. So when the user deletes
// their account, the client is the only party that can say which anonymous journals were owed
// to it. It presents those tokens to delete_claimed_anonymous_accounts before deleting itself,
// and the pre-sign-in journal goes with the account instead of surviving it.
//
// ONLY a claim bound to this uid qualifies. The destination has to be recorded, not inferred.
//
// An unbound claim was minted before its session switch completed, so its destination is still
// undecided, and it is tempting to read one on this device as belonging to the sign-in that
// produced this account. That inference does not hold: the claim contract lets the FIRST
// permanent session redeem an unbound token, so a stale one left by an earlier interrupted
// sign-in can still be sitting here when an entirely unrelated account is deleted. Presenting
// it would erase that other anonymous journal, on the strength of nothing but possession of a
// token — and this path deletes, so a wrong guess is unrecoverable.
//
// The cost of excluding them is that an unbound claim's journal can outlive the deletion, which
// is the narrower, reversible failure: it is still there to erase later. Binding a claim to its
// destination durably at mint time is what would let this include them safely.
//
// A claim bound to a DIFFERENT uid is excluded for the same reason, more obviously.

import type { PendingMergeClaim } from './pendingMergeClaims';

export function claimTokensToErase(
  claims: readonly PendingMergeClaim[],
  uid: string | null,
): string[] {
  if (!uid) return [];
  return claims.filter((c) => c.destination === uid).map((c) => c.token);
}
