/**
 * Which anonymous account's queued takes a proven merge moved into which account (GOO-526).
 *
 * A successful `claim_anonymous_data` moves the anonymous journal into the permanent account, but
 * the transcription queue lives on the device and names its owner per job. Every take still queued
 * under the anonymous uid then stayed foreign to the live session, never drained, and showed no card.
 *
 * Three pure pieces, so each rule is pinned by tests; the recording I/O has separate harnesses,
 * while `supabase/auth.ts` remains outside the coverage gate:
 *
 *   - The merged-owner list, kept in AsyncStorage: pairs `{from, to}`, newest first, one hop only.
 *     A `to` is never also a `from`, so no uid resolves through two merges.
 *   - The origin record, kept in SecureStore beside the claim: the anonymous uid a claim was minted
 *     from, paired with that claim's token so a record left over from an earlier claim proves nothing.
 *   - The proof decision: whether an outcome, and what this process knows about the claim, prove
 *     which source moved into which destination. Only a pair from here may re-own a take.
 */

import { provesMergeCommitted, type PendingClaimOutcome } from './mergeClaimOutcome';

export interface MergedTakeOwner {
  readonly from: string;
  readonly to: string;
}

/** AsyncStorage key of the merged-owner list. Older bundles never read it. */
export const MERGED_TAKE_OWNERS_KEY = 'goodparts.transcriptionQueue.mergedOwners.v1';
/**
 * How many pairs the list keeps before evicting pairs no queued take references. A device sees one
 * merge per anonymous stint, so this is a bound on a corrupt or runaway value, not a working limit.
 */
export const MAX_MERGED_TAKE_OWNERS = 16;

const UNREADABLE = Symbol('unreadable');

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return UNREADABLE;
  }
}

function isUid(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isOwner(value: unknown): value is MergedTakeOwner {
  if (typeof value !== 'object' || value === null) return false;
  const { from, to } = value as { from?: unknown; to?: unknown };
  return isUid(from) && isUid(to) && from !== to;
}

/**
 * Whether `owner` can join `list` without breaking one of its rules: one destination per source, and
 * no chain in either direction. A pair already listed fails too, which keeps additions idempotent.
 */
function fitsList(list: readonly MergedTakeOwner[], owner: MergedTakeOwner): boolean {
  return !list.some(
    (listed) => listed.from === owner.from || listed.from === owner.to || listed.to === owner.from,
  );
}

/**
 * `list` with its oldest pairs evicted down to `max`, skipping any pair whose source a queued take
 * still references. The newest pair is never evicted: it may be the one a take still being stopped
 * needs, and that take is not in the queue yet. With `referencedUids` null (the queue could not be
 * read, so nothing is known to be unreferenced) nothing is evicted and the list may exceed `max`.
 */
function capped(
  list: readonly MergedTakeOwner[],
  referencedUids: ReadonlySet<string> | null,
  max: number,
): readonly MergedTakeOwner[] {
  if (referencedUids === null || list.length <= max) return list;
  const evicted = new Set(
    list
      .map((_, index) => index)
      .filter((index) => index > 0 && !referencedUids.has(list[index].from))
      .slice(-(list.length - max)),
  );
  return evicted.size === 0 ? list : list.filter((_, index) => !evicted.has(index));
}

/**
 * Reads the stored list. `corrupt` is true only for a value that is not a JSON array; entries that
 * break a rule (not two different non-empty uids, a second destination for one source, or either
 * half of a chain) are dropped one by one, and the rest kept, newest first, up to
 * {@link MAX_MERGED_TAKE_OWNERS}.
 */
export function parseMergedTakeOwners(raw: string | null): {
  owners: MergedTakeOwner[];
  corrupt: boolean;
} {
  if (raw === null) return { owners: [], corrupt: false };
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) return { owners: [], corrupt: true };
  const valid = parsed.filter(isOwner).map(({ from, to }) => ({ from, to }));
  const sources = new Set(valid.map((owner) => owner.from));
  const destinations = new Set(valid.map((owner) => owner.to));
  const owners = valid
    // Both halves of a chain go, the same test `fitsList` applies on the write side. Dropping only
    // the entry whose destination is another's source would keep the second hop — a pair whose
    // source is a permanent account, which would re-own that account's takes with nothing proven.
    .filter((owner) => !sources.has(owner.to) && !destinations.has(owner.from))
    .filter((owner, index, list) => list.findIndex((kept) => kept.from === owner.from) === index)
    .slice(0, MAX_MERGED_TAKE_OWNERS);
  return { owners, corrupt: false };
}

export function serializeMergedTakeOwners(list: readonly MergedTakeOwner[]): string {
  return JSON.stringify(list.map(({ from, to }) => ({ from, to })));
}

/**
 * `list` with `owner` added first, then capped (see `capped`). Returns `list` itself for a pair that
 * is invalid, already listed, names a source already mapped elsewhere (the first proof stands), or
 * would chain onto a listed pair.
 */
export function withMergedTakeOwner(
  list: readonly MergedTakeOwner[],
  owner: MergedTakeOwner,
  referencedUids: ReadonlySet<string> | null,
  max: number = MAX_MERGED_TAKE_OWNERS,
): readonly MergedTakeOwner[] {
  if (!isOwner(owner) || !fitsList(list, owner)) return list;
  return capped([owner, ...list], referencedUids, max);
}

/**
 * `primary` followed by each `secondary` pair that fits (see `withMergedTakeOwner`), then capped.
 * Memory is `primary` and storage `secondary`, so a pair this process proved wins over one read back.
 * Returns `primary` itself when nothing is added or evicted.
 */
export function unionMergedTakeOwners(
  primary: readonly MergedTakeOwner[],
  secondary: readonly MergedTakeOwner[],
  referencedUids: ReadonlySet<string> | null,
  max: number = MAX_MERGED_TAKE_OWNERS,
): readonly MergedTakeOwner[] {
  const merged = secondary.reduce<readonly MergedTakeOwner[]>(
    (list, owner) => (isOwner(owner) && fitsList(list, owner) ? [...list, owner] : list),
    primary,
  );
  return capped(merged, referencedUids, max);
}

/**
 * The owner a take stamped `uid` has after the listed merges: the destination for a merged source,
 * and `uid` itself otherwise, including a missing or empty one. One hop only.
 */
export function ownerAfterMerge(
  uid: string | null | undefined,
  list: readonly MergedTakeOwner[],
): string | null | undefined {
  if (!isUid(uid)) return uid;
  return list.find((owner) => owner.from === uid)?.to ?? uid;
}

/**
 * SecureStore key of the origin record. Load-bearing, unlike the advisory source key in auth.ts: it is
 * what proves the source of a claim redeemed by a later launch.
 */
export const MERGE_CLAIM_ORIGIN_KEY = 'goodparts.pendingMergeClaimOrigin.v1';
const CLAIM_ORIGIN_VERSION = 1;

export function encodeClaimOrigin(token: string, sourceUid: string): string {
  return JSON.stringify({ v: CLAIM_ORIGIN_VERSION, token, sourceUid });
}

/**
 * The anonymous uid an origin record names, only when the record is for `claimToken`. Anything else,
 * including a record left from an earlier claim whose clear did not persist, proves nothing.
 */
export function claimOriginSource(raw: string | null, claimToken: string): string | null {
  if (raw === null) return null;
  const parsed = parseJson(raw);
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { v, token, sourceUid } = parsed as { v?: unknown; token?: unknown; sourceUid?: unknown };
  if (v !== CLAIM_ORIGIN_VERSION || !isUid(token) || token !== claimToken || !isUid(sourceUid)) {
    return null;
  }
  return sourceUid;
}

/** A claim this process minted: when minting started, from which account, and every destination sent. */
export interface ClaimMint {
  readonly startedAt: number;
  readonly sourceUid: string;
  readonly sentTo: readonly string[];
}

export function withSentDestination(mint: ClaimMint, uid: string): ClaimMint {
  return mint.sentTo.includes(uid) ? mint : { ...mint, sentTo: [...mint.sentTo, uid] };
}

export interface MergeProofInput {
  readonly outcome: PendingClaimOutcome;
  /** The `expectedUid` of the redeem that produced `outcome`. */
  readonly destinationUid: string;
  /** The ledger's mint for this claim's token, or null when this process did not mint it. */
  readonly mintedHere: ClaimMint | null;
  /** `claimOriginSource` for this claim's token. */
  readonly originSourceUid: string | null;
}

export type MergeProofSkipReason =
  | 'not-proven'
  | 'no-source'
  | 'source-conflict'
  | 'destination-unproven'
  | 'invalid';

export type MergeProofDecision =
  | { kind: 'restamp'; owner: MergedTakeOwner }
  | { kind: 'skip'; reason: MergeProofSkipReason };

function skip(reason: MergeProofSkipReason): MergeProofDecision {
  return { kind: 'skip', reason };
}

/** Whether every request sent for this mint named `uid`, and at least one did. */
function sentOnlyTo(mint: ClaimMint | null, uid: string): boolean {
  return mint !== null && mint.sentTo.length > 0 && mint.sentTo.every((sent) => sent === uid);
}

/**
 * Whether an outcome proves which account's takes moved where, and so may re-own them. In order:
 *
 *  1. The outcome must prove a commit (`provesMergeCommitted`).
 *  2. The source is the mint's, or the origin record's; both known and different refuses, since
 *     neither can then be trusted.
 *  3. A `claim_not_found` proven consumed says an earlier request committed, not which one. Unless
 *     every request this process sent for the token named this destination, that commit may have
 *     gone to another account, and moving the takes here would hand one person's audio to another.
 *     A `merged` answer needs no such check: that request named this destination and succeeded.
 *  4. Source and destination must be two different non-empty uids.
 */
export function mergedTakeOwnerFor(input: MergeProofInput): MergeProofDecision {
  const { outcome, destinationUid, mintedHere, originSourceUid } = input;
  if (!provesMergeCommitted(outcome)) return skip('not-proven');
  const mintedSource = mintedHere?.sourceUid ?? null;
  if (mintedSource !== null && originSourceUid !== null && mintedSource !== originSourceUid) {
    return skip('source-conflict');
  }
  const source = mintedSource ?? originSourceUid;
  if (source === null) return skip('no-source');
  if (outcome.kind === 'spent' && !sentOnlyTo(mintedHere, destinationUid)) {
    return skip('destination-unproven');
  }
  if (!isUid(source) || !isUid(destinationUid) || source === destinationUid) return skip('invalid');
  return { kind: 'restamp', owner: { from: source, to: destinationUid } };
}
