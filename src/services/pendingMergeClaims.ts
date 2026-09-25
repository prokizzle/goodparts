/**
 * The pending merge claims this device holds, as one list (GOO-579).
 *
 * The app used to keep one claim in four keys, so a newer mint overwrote a claim still owed to
 * another account. The list keeps every claim until it redeems, is spent, or passes the client's
 * TTL estimate, and refuses a fifth live one rather than drop it. Each entry carries its own token,
 * source, destination and mint time, so they can never be paired inconsistently (GOO-582).
 *
 * Pure: nothing here does I/O or mutates its input. pendingClaimStore.ts loads and saves the list.
 */
export interface PendingMergeClaim {
  readonly token: string;
  /** The anonymous account the claim moves, when its source is proven. */
  readonly sourceUid: string | null;
  /**
   * The account the claim may be redeemed into, or UNBOUND_CLAIM_DESTINATION before the switch.
   * Named explicitly rather than left implicit, because the token alone names only the source:
   * without a recorded destination, any later session could redeem the claim into itself
   * (GOO-557). Set to the destination uid once the sign-in's session switch has succeeded, or by
   * failedSwitchError when a switch reported failure but the live session shows it happened
   * anyway, so a uid here always names a permanent account.
   */
  readonly destination: string;
  /** When minting started, client clock, epoch ms. */
  readonly mintedAt: number;
}

export const PENDING_MERGE_CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';
export const MAX_PENDING_CLAIMS = 4;
/**
 * How long the client keeps a claim before treating it as expired: the server's merge_claim_ttl()
 * of 24 hours (20260924000001, GOO-545) plus the five-minute margin it has always allowed for
 * mergeClaimRetry's follow-ups. An estimate for pruning only; the server decides. It was 65
 * minutes against the old one-hour TTL, and pruning at that age now would drop a deferred merge
 * the server would still redeem (GOO-750).
 */
export const CLAIM_CLIENT_TTL_MS = 24 * 60 * 60_000 + 5 * 60_000;

const VERSION = 1;

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

function toClaim(value: unknown): PendingMergeClaim | null {
  if (typeof value !== 'object' || value === null) return null;
  const { token, sourceUid, destination, mintedAt } = value as Record<string, unknown>;
  if (!isText(token) || !isText(destination)) return null;
  if (sourceUid !== null && !isText(sourceUid)) return null;
  if (typeof mintedAt !== 'number' || !Number.isFinite(mintedAt)) return null;
  return { token, sourceUid, destination, mintedAt };
}

export function parsePendingClaims(raw: string | null): readonly PendingMergeClaim[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return [];
  const { v, claims } = parsed as { v?: unknown; claims?: unknown };
  if (v !== VERSION || !Array.isArray(claims)) return [];
  return claims.reduce<readonly PendingMergeClaim[]>((kept, entry) => {
    const next = toClaim(entry);
    if (!next || kept.some((c) => c.token === next.token)) return kept;
    return [...kept, next];
  }, []);
}

export function serializePendingClaims(list: readonly PendingMergeClaim[]): string {
  return JSON.stringify({ v: VERSION, claims: list });
}

/**
 * Drops every claim past the client's TTL estimate (GOO-582). Pure extraction of the predicate
 * `addPendingClaim` already applied to the whole list before adding: every mint prunes the whole
 * list, not only the token being added, so an expired claim held for another account ages out on
 * the next mint too. Not used by `pendingClaimStore.load()`: a load must still hand an expired
 * claim to `redeemStoredClaim`, which is what turns it into a reported, cleared `spent` outcome
 * (GOO-524) rather than one that silently disappears.
 */
export function pruneExpiredClaims(
  list: readonly PendingMergeClaim[],
  now: number,
): readonly PendingMergeClaim[] {
  return list.filter((c) => now - c.mintedAt <= CLAIM_CLIENT_TTL_MS);
}

/**
 * Adds a claim, pruning expired entries, the same-token entry it replaces, and — when
 * `claim.sourceUid` is proven — every other entry from that same source (GOO-579).
 *
 * A mint from source S proves S is still the live anonymous session, so no earlier sign-in from S
 * ever switched: every other stored claim with that `sourceUid` is dead. Left in place, one could be
 * an orphaned unbound claim from a failed best-effort `removeClaim` that a later session redeems into
 * the wrong account, or could cause a false cold-launch `claim_not_found` notice once S's journal has
 * already merged elsewhere through this new claim. A `sourceUid` of null is never dropped by this
 * rule — there is no proof behind it to act on.
 */
export function addPendingClaim(
  list: readonly PendingMergeClaim[],
  claim: PendingMergeClaim,
  now: number,
): { full: true } | { full: false; list: readonly PendingMergeClaim[] } {
  const live = pruneExpiredClaims(list, now).filter(
    (c) => c.token !== claim.token && (claim.sourceUid === null || c.sourceUid !== claim.sourceUid),
  );
  if (live.length >= MAX_PENDING_CLAIMS) return { full: true };
  return { full: false, list: [...live, claim] };
}

export function bindPendingClaim(
  list: readonly PendingMergeClaim[],
  token: string,
  uid: string,
): readonly PendingMergeClaim[] {
  return list.map((c) => (c.token === token ? { ...c, destination: uid } : c));
}

export function removePendingClaim(
  list: readonly PendingMergeClaim[],
  token: string,
): readonly PendingMergeClaim[] {
  return list.filter((c) => c.token !== token);
}

/** Oldest mint first; Array.prototype.sort is stable, so ties keep list order. */
export function oldestFirst(list: readonly PendingMergeClaim[]): readonly PendingMergeClaim[] {
  return [...list].sort((a, b) => a.mintedAt - b.mintedAt);
}
