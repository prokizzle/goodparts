/**
 * What this process remembers about the merge-claim tokens it handles (GOO-524, GOO-526).
 *
 * All of it in memory on purpose. None of it decides whether a claim is redeemed:
 *
 *   - Each token this process minted: when minting started, the anonymous uid the mint named, and
 *     every destination a `claim_anonymous_data` request for it has named since. A token from an
 *     earlier launch has no entry. The mint time is evidence for the spent-claim notice, see
 *     `claimNotFoundProvesConsumed`; the source and destinations are evidence for re-owning queued
 *     takes after a `claim_not_found` proven consumed, see `mergedTakeOwnerFor`.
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
import { withSentDestination, type ClaimMint } from './mergedTakeOwners';

export interface MergeClaimTokenLedger {
  /**
   * Records that this process minted `token` from the anonymous account `sourceUid`, starting at
   * `startedAtMs`, taken before the mint request. No request has named a destination yet.
   */
  recordMint: (token: string, startedAtMs: number, sourceUid: string) => void;
  /**
   * Records the destination a `claim_anonymous_data` request for `token` is about to name. Call it
   * before the request is sent: a request whose answer is lost may still have committed there.
   * Ignored for a token this process did not mint, which no `consumed` proof can cover anyway.
   */
  recordSentDestination: (token: string, destinationUid: string) => void;
  /** The mint this process recorded for `token`, or null for a token it did not mint. */
  mintFor: (token: string) => ClaimMint | null;
  /**
   * Records that `token` settled, redeemed or refused as spent, and then runs `clear`, the removal
   * of the stored claim, resolving once it has.
   */
  settleAndClear: (token: string, clear: () => Promise<void>) => Promise<void>;
  /** What a refusal of `token`, answered at `answeredAtMs`, carries into `outcomeForFailure`. */
  evidenceFor: (token: string, answeredAtMs: number) => ClaimFailureEvidence;
}

export function createMergeClaimTokenLedger(): MergeClaimTokenLedger {
  const mints = new Map<string, ClaimMint>();
  const settled = new Set<string>();
  return {
    recordMint: (token, startedAtMs, sourceUid) => {
      mints.set(token, { startedAt: startedAtMs, sourceUid, sentTo: [] });
    },
    recordSentDestination: (token, destinationUid) => {
      const mint = mints.get(token);
      if (mint) mints.set(token, withSentDestination(mint, destinationUid));
    },
    mintFor: (token) => mints.get(token) ?? null,
    settleAndClear: async (token, clear) => {
      settled.add(token);
      await clear();
    },
    evidenceFor: (token, answeredAtMs) => ({
      settledBefore: settled.has(token),
      consumed: claimNotFoundProvesConsumed(mints.get(token)?.startedAt, answeredAtMs),
    }),
  };
}
