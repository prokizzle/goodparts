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
 *   - The source uid stored on the pending claim, paired with its token in the same record.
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

function ownerFields(value: unknown): { from?: unknown; to?: unknown } {
  return typeof value === 'object' && value !== null
    ? (value as { from?: unknown; to?: unknown })
    : {};
}

function isOwner(value: unknown): value is MergedTakeOwner {
  const { from, to } = ownerFields(value);
  return isUid(from) && isUid(to) && from !== to;
}

/**
 * Whether `entry` names the mapping `kept` already carries, whatever else it holds. Extra fields
 * are ignored on purpose: a newer bundle may write a field this one does not read, and the pair it
 * names still resolves here. The key is versioned (see {@link MERGED_TAKE_OWNERS_KEY}), so a shape
 * change that cannot be read one pair at a time gets its own key rather than sharing this one.
 */
function namesOwner(entry: unknown, kept: MergedTakeOwner): boolean {
  return isOwner(entry) && entry.from === kept.from && entry.to === kept.to;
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
 * Reads the stored list, newest first, up to {@link MAX_MERGED_TAKE_OWNERS}. Entries that break a
 * rule (not two different non-empty uids, a second destination for one source, either half of a
 * chain) are dropped one by one and the rest kept, so one bad entry never costs the whole list.
 *
 * `corrupt` is true for a value that is not a JSON array AND for a value that lost an entry to any
 * of those rules — it means "this list may be missing a mapping", not "the value was unparseable".
 * A dropped entry is exactly as dangerous as an unreadable value, one level down: the survivors
 * look like a complete list, so the count answers confidently with a merge pair missing, a take a
 * proven merge already moved into the account signing in looks foreign, and the 0 that leaves
 * waves the switch through. Nothing in the entry says which mapping it was, so the reader cannot
 * tell a truncated `{from}` from a pair that never named a destination (GOO-591).
 *
 * A drop is silent only when the surviving list means the same thing, which is provable for one
 * shape: an entry naming a mapping already kept (see {@link namesOwner}), including one a newer
 * bundle wrote extra fields onto. Everything else — a self-pair, a second destination for a
 * source, either half of a chain, an entry past the cap — costs a mapping this list cannot get
 * back, so the count must not answer from it.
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
  const corrupt = parsed.some((entry) => !owners.some((kept) => namesOwner(entry, kept)));
  return { owners, corrupt };
}

/**
 * Every pair, as two uids each. Not capped: a list this long is durable data, and trimming it on
 * the way to disk would destroy pairs `capped` deliberately kept (a source a queued take still
 * references is never evicted, and nothing is evicted at all while the queue is unreadable).
 *
 * So this is a round trip only up to {@link MAX_MERGED_TAKE_OWNERS}. A longer list — reachable, if
 * barely — comes back from `parseMergedTakeOwners` short and `corrupt`, which stops the count
 * answering from a list it could not read whole. The write side keeps the pairs; the read side
 * refuses to pretend it has them.
 */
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
export function ownerAfterMerge(uid: string, list: readonly MergedTakeOwner[]): string;
export function ownerAfterMerge(
  uid: string | null | undefined,
  list: readonly MergedTakeOwner[],
): string | null | undefined;
export function ownerAfterMerge(
  uid: string | null | undefined,
  list: readonly MergedTakeOwner[],
): string | null | undefined {
  if (!isUid(uid)) return uid;
  return list.find((owner) => owner.from === uid)?.to ?? uid;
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
  /** The source uid stored on the pending claim. */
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
 *  2. The source is the mint's, or the stored claim's; both known and different refuses, since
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
