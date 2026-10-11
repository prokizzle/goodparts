/**
 * Offering the review after a single-entry delete (GOO-1041), and handing its rows to the review
 * screen.
 *
 * Offered only for a delete the flow confirmed (`kind: 'deleted'`, which covers both the "Entry
 * deleted" and the "with exceptions" receipts), never after kept, refused, unknown, not started or
 * unavailable, and only when the fresh read finds at least one row to offer. A failed read offers
 * nothing.
 *
 * The rows reach the screen through process memory, not URL params: they carry names, and a route's
 * params can end up in navigation state and breadcrumbs. One slot, keyed by a token in the route,
 * so a screen opened for an older review finds nothing rather than another review's rows.
 */
import {
  hasReviewCandidates,
  reviewItems,
  type ReviewCandidates,
  type ReviewFacts,
  type ReviewItem,
} from './entryDeleteReview';

export interface ReviewOffer {
  items: ReviewItem[];
  /** What the read threw, when it did; no review is offered then. */
  error: unknown;
}

export async function loadEntryDeleteReview(
  resultKind: string,
  candidates: ReviewCandidates,
  read: (candidates: ReviewCandidates) => Promise<ReviewFacts>,
): Promise<ReviewOffer> {
  if (resultKind !== 'deleted' || !hasReviewCandidates(candidates)) return { items: [], error: null };
  try {
    return { items: reviewItems(await read(candidates)), error: null };
  } catch (e) {
    return { items: [], error: e };
  }
}

export interface PendingReview {
  token: string;
  /** The account the delete was offered to; the screen acts only while it is still current. */
  uid: string | null;
  items: ReviewItem[];
}

let pending: PendingReview | null = null;
let issued = 0;

/** Holds the rows for the review screen and returns the token its route carries. */
export function handOffReview(uid: string | null, items: readonly ReviewItem[]): string {
  issued += 1;
  const token = String(issued);
  pending = { token, uid, items: [...items] };
  return token;
}

export function pendingReview(token: string | undefined): PendingReview | null {
  return pending && pending.token === token ? pending : null;
}

/** Drops the rows once the screen closes. A newer review's rows stay. */
export function clearReview(token: string | undefined): void {
  if (pending && pending.token === token) pending = null;
}
