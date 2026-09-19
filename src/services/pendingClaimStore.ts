/**
 * Loads and saves the pending merge claims (GOO-579, GOO-582).
 *
 * The list lives in one SecureStore value written through claimSecureStore, so a save is either
 * confirmed on disk or reported as not durable. It is written unchunked, so a list larger than one
 * SecureStore value is refused rather than split across writes that could land apart.
 *
 * The first load after this ships migrates a claim from the four legacy keys. Those were written in
 * chunked form by the session adapter, so they are read and removed through it (`legacy`). They are
 * removed only after the migrated list is durable; a migration that fails leaves them for the next
 * load, and reports the store unreadable meanwhile.
 */
import type { ClaimSecureStore, DurableWrite } from './claimSecureStore';
import {
  claimFromLegacyKeys,
  LEGACY_CLAIM_KEYS,
  parsePendingClaims,
  PENDING_MERGE_CLAIMS_KEY,
  serializePendingClaims,
  type PendingMergeClaim,
} from './pendingMergeClaims';
import { MAX_CHUNK_BYTES, utf8ByteLength } from './secureSessionChunks';

export interface LegacyClaimStorage {
  get(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
}

export type LoadedClaims =
  | { readonly ok: true; readonly claims: readonly PendingMergeClaim[] }
  | { readonly ok: false };

export interface PendingClaimStore {
  load(): Promise<LoadedClaims>;
  save(claims: readonly PendingMergeClaim[]): Promise<DurableWrite>;
}

const LEGACY_KEYS = Object.values(LEGACY_CLAIM_KEYS);

export function createPendingClaimStore(deps: {
  secure: ClaimSecureStore;
  legacy: LegacyClaimStorage;
  now: () => number;
}): PendingClaimStore {
  const { secure, legacy, now } = deps;

  // Set once a load finds no legacy token (after cleaning up any leftovers) or completes a
  // durable migration. From then on this instance never reads the legacy keys again (GOO-582):
  // nothing writes them after this task, so re-reading them on every load only spends a
  // deadline-free secureSessionStorage round trip for an answer that cannot change. A failed
  // migration must NOT set this — the legacy keys are exactly what the next load has to retry.
  //
  // `legacy.get` goes through secureSessionStorage.getItem, which answers null on a read failure
  // the same way it does for a genuinely absent key (it degrades rather than throwing; see
  // secureStorage.ts). So a failed read of the legacy token also sets this flag, and this process
  // skips a real legacy claim until the app relaunches, which migrates it then. Accepted: nothing
  // writes the legacy keys any more, so there is nothing this process's later loads could still
  // catch that a relaunch will not.
  let legacyKeysGone = false;

  async function save(claims: readonly PendingMergeClaim[]): Promise<DurableWrite> {
    const value = serializePendingClaims(claims);
    // SecureStore's size limit is measured in UTF-8 bytes.
    if (utf8ByteLength(value) > MAX_CHUNK_BYTES) return 'not-durable';
    return secure.write(PENDING_MERGE_CLAIMS_KEY, value);
  }

  async function removeLegacyKeys(): Promise<void> {
    for (const key of LEGACY_KEYS) await legacy.remove(key);
  }

  async function loadWithMigration(claims: readonly PendingMergeClaim[]): Promise<LoadedClaims> {
    let token = await legacy.get(LEGACY_CLAIM_KEYS.token);
    if (token === null) {
      // The other three legacy keys mean nothing without a token — unless this first read of the
      // token itself simply failed (legacy.get degrades a failed read to null exactly like a
      // genuinely absent key). So the token is re-read here too, and if it comes back non-null this
      // time, this is a live claim, not leftovers: fall through to the migration below with the
      // values from this second read, rather than wiping it as a partial clear.
      const leftovers = await Promise.all(LEGACY_KEYS.map((key) => legacy.get(key)));
      const [reReadToken, ...rest] = leftovers;
      if (reReadToken !== null) {
        token = reReadToken;
      } else {
        if (rest.some((value) => value !== null)) await removeLegacyKeys();
        legacyKeysGone = true;
        return { ok: true, claims };
      }
    }
    const migrated = claimFromLegacyKeys(
      {
        token,
        destination: await legacy.get(LEGACY_CLAIM_KEYS.destination),
        source: await legacy.get(LEGACY_CLAIM_KEYS.source),
        origin: await legacy.get(LEGACY_CLAIM_KEYS.origin),
      },
      now(),
    );
    if (!migrated || claims.some((c) => c.token === migrated.token)) {
      await removeLegacyKeys();
      legacyKeysGone = true;
      return { ok: true, claims };
    }
    const next = [...claims, migrated];
    if ((await save(next)) !== 'durable') return { ok: false };
    await removeLegacyKeys();
    legacyKeysGone = true;
    return { ok: true, claims: next };
  }

  async function load(): Promise<LoadedClaims> {
    const stored = await secure.read(PENDING_MERGE_CLAIMS_KEY);
    if (!stored.ok) return { ok: false };
    const claims = parsePendingClaims(stored.value);

    // Not pruned here: an expired claim still has to reach redeemStoredClaim, which is what
    // turns it into a reported, cleared `spent` outcome (GOO-524) rather than one that silently
    // vanishes. Pruning happens only at mint time, in addPendingClaim.
    return legacyKeysGone ? { ok: true, claims } : await loadWithMigration(claims);
  }

  return { load, save };
}
