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
import { claimOriginSource, MERGE_CLAIM_ORIGIN_KEY } from './mergedTakeOwners';

export interface PendingMergeClaim {
  readonly token: string;
  /** The anonymous account the claim moves. Null only for a migrated claim with no provable source. */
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
 * How long the client keeps a claim before treating it as expired: the server's one-hour
 * merge_claim_ttl() plus the margin mergeClaimRetry's follow-ups already allow (about 64 minutes).
 * An estimate for pruning only; the server decides.
 */
export const CLAIM_CLIENT_TTL_MS = 65 * 60_000;

/**
 * The destination a migrated legacy claim gets when its destination key was missing or empty.
 *
 * Not {@link UNBOUND_CLAIM_DESTINATION}: `legacy.get` goes through `secureSessionStorage.getItem`,
 * which answers null for a failed read exactly the same as for a genuinely absent key. Reusing
 * "unbound" here would make a keychain hiccup indistinguishable from a claim that was never bound at
 * all, and an explicitly unbound claim may be redeemed by the first permanent account proven to hold
 * it — so a failed read of a claim actually bound to account B could hand it to whichever permanent
 * account C happens to be live (GOO-557). This value holds instead: it is not a uuid, so it can't
 * match any account, and it isn't `UNBOUND_CLAIM_DESTINATION`, so `pendingClaimDecision` treats it as
 * bound to an account that never matches and the claim just sits there until the mint-time TTL prune
 * retires it.
 */
export const LEGACY_UNKNOWN_DESTINATION = 'legacy-unknown';

/** The single-claim keys this list replaces, read once by the migration in pendingClaimStore.ts. */
export const LEGACY_CLAIM_KEYS = {
  token: 'goodparts.pendingMergeClaim',
  destination: 'goodparts.pendingMergeClaimDestination',
  source: 'goodparts.pendingMergeClaimSource',
  origin: MERGE_CLAIM_ORIGIN_KEY,
} as const;

export interface LegacyClaimValues {
  readonly token: string | null;
  readonly destination: string | null;
  readonly source: string | null;
  readonly origin: string | null;
}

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
 * already merged elsewhere through this new claim. A `sourceUid` of null (migrated, unproven) is
 * never dropped by this rule — there is no proof behind it to act on.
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

/**
 * The claim the four legacy keys describe. `now` stands in for the unknown mint time, which can
 * only make the client keep it longer than the server will; the server's TTL still decides.
 *
 * `sourceUid` is the origin record's proof only, never `values.source`. That legacy key is
 * advisory — kept for a spent-claim Sentry tag, and never proof of which account's queued takes a
 * merge moved (GOO-526) — and the migrated claim's `sourceUid` is no longer advisory once it is
 * the list's own field: `redeemOneClaim` uses it directly as the re-own proof, so a stale or wrong
 * advisory value would let takes move to the wrong account. `values.source` is kept in
 * {@link LegacyClaimValues} only so the migration can still read it for that Sentry tag.
 */
export function claimFromLegacyKeys(values: LegacyClaimValues, now: number): PendingMergeClaim | null {
  if (!isText(values.token)) return null;
  return {
    token: values.token,
    sourceUid: claimOriginSource(values.origin, values.token),
    destination: isText(values.destination) ? values.destination : LEGACY_UNKNOWN_DESTINATION,
    mintedAt: now,
  };
}
