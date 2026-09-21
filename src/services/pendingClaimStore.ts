/**
 * Loads and saves the pending merge claims (GOO-579, GOO-582).
 *
 * The list lives in one SecureStore value written through claimSecureStore, so a save is either
 * confirmed on disk or reported as not durable. It is written unchunked, so a list larger than one
 * SecureStore value is refused rather than split across writes that could land apart.
 */
import type { ClaimSecureStore, DurableWrite } from './claimSecureStore';
import {
  parsePendingClaims,
  PENDING_MERGE_CLAIMS_KEY,
  serializePendingClaims,
  type PendingMergeClaim,
} from './pendingMergeClaims';
import { MAX_CHUNK_BYTES, utf8ByteLength } from './secureSessionChunks';

export type LoadedClaims =
  | { readonly ok: true; readonly claims: readonly PendingMergeClaim[] }
  | { readonly ok: false };

export interface PendingClaimStore {
  load(): Promise<LoadedClaims>;
  save(claims: readonly PendingMergeClaim[]): Promise<DurableWrite>;
}

export function createPendingClaimStore(deps: {
  secure: ClaimSecureStore;
}): PendingClaimStore {
  const { secure } = deps;

  async function save(claims: readonly PendingMergeClaim[]): Promise<DurableWrite> {
    const value = serializePendingClaims(claims);
    // SecureStore's size limit is measured in UTF-8 bytes.
    if (utf8ByteLength(value) > MAX_CHUNK_BYTES) return 'not-durable';
    return secure.write(PENDING_MERGE_CLAIMS_KEY, value);
  }

  async function load(): Promise<LoadedClaims> {
    const stored = await secure.read(PENDING_MERGE_CLAIMS_KEY);
    if (!stored.ok) return { ok: false };
    const claims = parsePendingClaims(stored.value);

    // Not pruned here: an expired claim still has to reach redeemStoredClaim, which is what
    // turns it into a reported, cleared `spent` outcome (GOO-524) rather than one that silently
    // vanishes. Pruning happens only at mint time, in addPendingClaim.
    return { ok: true, claims };
  }

  return { load, save };
}
