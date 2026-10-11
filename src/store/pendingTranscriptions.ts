/**
 * Pure reducer over the store's optimistic pending-transcription cards.
 *
 * A pending card mirrors a background {@link TranscriptionJob} by `jobId` and
 * lives in the journal feed from the moment capture stops until the entry is
 * saved (resolve) or the user discards a failed take. Its status is only ever
 * 'transcribing', 'failed', 'consent' (awaiting the owner's OK), 'offline'
 * (a cloud take awaiting reconnect), 'paused' (a cloud take held while cloud transcription is
 * switched off, GOO-1019), or 'stranded' (another account's take, discard only) — a successful transcription is REMOVED (the real
 * entry replaces it), never marked "done".
 *
 * These functions are pure: no I/O, no `Date.now()`/`Math.random()`, and they
 * never mutate their inputs (every export returns a NEW array). `createdAt` is
 * stamped once at the impure stop-path boundary in `recording.ts` and merely
 * carried through here, so the card, the persisted job, and the feed ordering
 * all share one wall-clock value (stable across a kill/rehydrate). Kept
 * store-decoupled — this module imports NOTHING from the store.
 */

import type { ReflectSubjectRef } from '../data/reflectSubject';

export interface PendingTranscription {
  /** SAME id as the {@link TranscriptionJob} it mirrors — the card key. */
  jobId: string;
  durationSec: number;
  promptId: string | null;
  /** == the job's `createdAt` (shared source of truth, drives feed order). */
  createdAt: number;
  status: 'transcribing' | 'failed' | 'offline' | 'paused' | 'consent' | 'stranded';
  /** Set only when `status === 'failed'`. */
  error?: string;
  /** The part, person, entry or insight the take is about, from its job; absent when it names
   *  nothing. Home retires the day's card about it while the take is pending (GOO-910). */
  subject?: ReflectSubjectRef;
}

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
  return withHeldStatus(list, jobId, 'offline');
}

/**
 * Flip the card matching `jobId` to `{ ...card, status: 'paused' }` — a cloud take held while
 * cloud transcription is switched off on the server (the cloud_voice kill switch, GOO-1019). Like
 * 'offline', it is neither running nor failed, and it resumes when the switch is back on.
 */
export function markPaused(
  list: PendingTranscription[],
  jobId: string,
): PendingTranscription[] {
  return withHeldStatus(list, jobId, 'paused');
}

function withHeldStatus(
  list: PendingTranscription[],
  jobId: string,
  status: 'offline' | 'paused',
): PendingTranscription[] {
  if (!list.some((card) => card.jobId === jobId)) return list;
  return list.map((card) => (card.jobId === jobId ? { ...card, status } : card));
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
