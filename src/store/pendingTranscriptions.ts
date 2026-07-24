/**
 * Pure reducer over the store's optimistic pending-transcription cards.
 *
 * A pending card mirrors a background {@link TranscriptionJob} by `jobId` and
 * lives in the journal feed from the moment capture stops until the entry is
 * saved (resolve) or the user discards a failed take. Its status is only ever
 * 'transcribing', 'failed', or 'offline' (a cloud take queued while the device is
 * offline, awaiting reconnect) — a successful transcription is REMOVED (the real
 * entry replaces it), never marked "done".
 *
 * These functions are pure: no I/O, no `Date.now()`/`Math.random()`, and they
 * never mutate their inputs (every export returns a NEW array). `createdAt` is
 * stamped once at the impure stop-path boundary in `recording.ts` and merely
 * carried through here, so the card, the persisted job, and the feed ordering
 * all share one wall-clock value (stable across a kill/rehydrate). Kept
 * store-decoupled — `mergeForFeed` is generic over the entry shape so this
 * module imports NOTHING from the store.
 */

export interface PendingTranscription {
  /** SAME id as the {@link TranscriptionJob} it mirrors — the card key. */
  jobId: string;
  durationSec: number;
  promptId: string | null;
  /** == the job's `createdAt` (shared source of truth, drives feed order). */
  createdAt: number;
  status: 'transcribing' | 'failed' | 'offline';
  /** Set only when `status === 'failed'`. */
  error?: string;
}

/**
 * Tagged union returned by {@link mergeForFeed}. Generic over the entry shape
 * `E` so the pure reducer stays decoupled from the store's `JournalEntry`.
 */
export type FeedItem<E> =
  | { kind: 'pending'; value: PendingTranscription }
  | { kind: 'entry'; value: E };

/**
 * UPSERT by `jobId`: if a card with `pending.jobId` already exists, REPLACE it
 * in place (same index, so position/order is stable); otherwise append.
 *
 * In-place replace is what makes Retry a single call — re-add the same
 * `jobId`+`createdAt` with status 'transcribing' (clearing `error`) and the
 * card does not jump.
 */
export function add(
  list: PendingTranscription[],
  pending: PendingTranscription,
): PendingTranscription[] {
  const index = list.findIndex((card) => card.jobId === pending.jobId);
  if (index === -1) return [...list, pending];
  return list.map((card, i) => (i === index ? pending : card));
}

/**
 * Flip the card matching `jobId` to `{ ...card, status: 'failed', error }`;
 * non-matching cards are untouched. If `jobId` is absent, return `list`
 * unchanged.
 */
export function fail(
  list: PendingTranscription[],
  jobId: string,
  error: string,
): PendingTranscription[] {
  // Same-reference when nothing matches: map() would otherwise always allocate a
  // fresh array, so a store set() to it re-renders subscribers for no change.
  if (!list.some((card) => card.jobId === jobId)) return list;
  return list.map((card) =>
    card.jobId === jobId ? { ...card, status: 'failed' as const, error } : card,
  );
}

/**
 * Flip the card matching `jobId` to `{ ...card, status: 'offline' }` — a cloud take
 * held because the device is offline (neither running nor failed; it auto-retries on
 * reconnect). Same-reference when nothing matches so a no-op doesn't churn subscribers.
 */
export function markOffline(
  list: PendingTranscription[],
  jobId: string,
): PendingTranscription[] {
  if (!list.some((card) => card.jobId === jobId)) return list;
  return list.map((card) =>
    card.jobId === jobId ? { ...card, status: 'offline' as const } : card,
  );
}

/**
 * Remove the card matching `jobId`; if absent, return `list` unchanged. This is
 * BOTH the success handoff (entry saved) and the Discard drop.
 */
export function resolve(
  list: PendingTranscription[],
  jobId: string,
): PendingTranscription[] {
  // Same-reference when nothing matches (filter() always allocates), so a no-op
  // resolve/discard doesn't churn subscribers.
  if (!list.some((card) => card.jobId === jobId)) return list;
  return list.filter((card) => card.jobId !== jobId);
}

/**
 * DISPLAY ORDER + DEDUP for the journal feed.
 *
 * Pending cards come FIRST — deduped to a unique `jobId` (first-wins), filtered
 * to `status` in {'transcribing','failed','offline'}, and sorted by `createdAt` DESC
 * (newest recording on top). Then `entries` are appended in the GIVEN order.
 * Result = `[ ...orderedPendingCards, ...entryItems ]` — pending ALWAYS above
 * entries.
 *
 * No cross-array (pending↔entry) dedup is attempted: pending (`jobId`) and
 * entry (`entryId`) are disjoint id spaces. "One card per recording across the
 * transition" is guaranteed by the temporal resolve-after-insert handoff, not
 * by this merge.
 */
export function mergeForFeed<E>(
  pending: PendingTranscription[],
  entries: E[],
): FeedItem<E>[] {
  const seen = new Set<string>();
  const pendingItems: FeedItem<E>[] = pending
    .filter((card) => {
      if (
        card.status !== 'transcribing' &&
        card.status !== 'failed' &&
        card.status !== 'offline'
      )
        return false;
      if (seen.has(card.jobId)) return false;
      seen.add(card.jobId);
      return true;
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((value) => ({ kind: 'pending' as const, value }));

  const entryItems: FeedItem<E>[] = entries.map((value) => ({
    kind: 'entry' as const,
    value,
  }));

  return [...pendingItems, ...entryItems];
}
