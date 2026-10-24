/**
 * Which `claim_anonymous_data` failures spend a merge claim, in one place (goodparts-0y2).
 *
 * A spent claim can never succeed, so it is cleared rather than kept for a retry. The RPC error
 * handling (`classifyClaimFailure`) has to find these codes in the server's message, the outcome
 * mapping (`outcomeForFailure`) has to turn them into `spent`, and the notice rule has to know a
 * spent outcome it has not recorded yet. Each used to carry its own copy of the list; a code added
 * to one and not the others would have been cleared by one path and retried by another.
 */

import type { ClaimRpcFailure, PendingClaimOutcome } from './mergeClaimOutcome';

/** The server's codes for a claim that can never succeed. Order is the message search order. */
export const SPENT_CLAIM_FAILURES = ['claim_not_found', 'not_anonymous', 'cannot_claim_self'] as const;

export type SpentClaimFailure = (typeof SPENT_CLAIM_FAILURES)[number];

export function isSpentClaimFailure(failure: ClaimRpcFailure): failure is SpentClaimFailure {
  return (SPENT_CLAIM_FAILURES as readonly ClaimRpcFailure[]).includes(failure);
}

/** The first spent code named inside a server error message, if any. */
export function spentClaimFailureIn(message: string): SpentClaimFailure | undefined {
  return SPENT_CLAIM_FAILURES.find((code) => message.includes(code));
}

/**
 * The reason of a spent outcome the notice rule has not recorded yet, or null.
 *
 * Null for an outcome already seen (`fresh` false), a `repeat` of a token already seen settled,
 * and a claim proven `consumed`: none of those says anything new to the user.
 */
export function newlySpentReason(outcome: PendingClaimOutcome, fresh: boolean): SpentClaimFailure | null {
  if (!fresh || outcome.kind !== 'spent') return null;
  if (outcome.repeat || outcome.consumed) return null;
  return outcome.reason;
}
