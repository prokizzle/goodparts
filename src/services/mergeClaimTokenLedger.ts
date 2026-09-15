/**
 * What this process remembers about the merge-claim tokens it handles (GOO-524).
 *
 * Two facts, both in memory on purpose, and both only evidence for the spent-claim notice, never for
 * whether a claim is redeemed:
 *
 *   - When this process started minting a token. A token from an earlier launch has no entry and
 *     keeps the neutral notice; see `claimNotFoundProvesConsumed`.
 *   - Whether a token has already settled here: redeemed, or refused as spent. Either way the stored
 *     claim is cleared next, and that clear is best-effort (the storage adapter swallows a failed
 *     delete), so the same token can be read and redeemed again and come back refused. That refusal
 *     says nothing new, and after a redemption it is not even true that the move failed: the rows
 *     are in the account. It is marked `repeat`, and the notice rule does not show it.
 *
 * A settlement is recorded only by `settleAndClear`, which records it before the clear starts, so no
 * attempt can find the token in between and a caller cannot clear a settled claim without recording
 * it.
 *
 * Pulled out of `supabase/auth.ts`, which is outside the coverage gate, so what a refusal after each
 * kind of settlement carries, and the order of record and clear, are pinned by tests.
 */

import { claimNotFoundProvesConsumed, type ClaimFailureEvidence } from './mergeClaimOutcome';

export interface MergeClaimTokenLedger {
  /** Records when this process started minting `token`, taken before the mint request. */
  recordMint: (token: string, startedAtMs: number) => void;
  /**
   * Records that `token` settled, redeemed or refused as spent, and then runs `clear`, the removal
   * of the stored claim, resolving once it has.
   */
  settleAndClear: (token: string, clear: () => Promise<void>) => Promise<void>;
  /** What a refusal of `token`, answered at `answeredAtMs`, carries into `outcomeForFailure`. */
  evidenceFor: (token: string, answeredAtMs: number) => ClaimFailureEvidence;
}

export function createMergeClaimTokenLedger(): MergeClaimTokenLedger {
  const mintStartedAt = new Map<string, number>();
  const settled = new Set<string>();
  return {
    recordMint: (token, startedAtMs) => {
      mintStartedAt.set(token, startedAtMs);
    },
    settleAndClear: async (token, clear) => {
      settled.add(token);
      await clear();
    },
    evidenceFor: (token, answeredAtMs) => ({
      settledBefore: settled.has(token),
      consumed: claimNotFoundProvesConsumed(mintStartedAt.get(token), answeredAtMs),
    }),
  };
}
