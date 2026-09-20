import { queueRuntime } from '../transcriptionQueueRuntime';
import { isDrainableBy, type TranscriptionJob } from '../transcriptionQueue';
import { ownerAfterMerge } from '../mergedTakeOwners';

/** Null when no callbacks are wired yet, which drains nothing — the safe direction. */
export function activeUid(): string | null {
  return queueRuntime.transcriptionCallbacks?.currentUid() ?? null;
}

/**
 * Whether a job's card may be written for the account that is active NOW.
 *
 * The drain awaits preparation, transcription and upload with no session held across them. If
 * the account changes while that work is in flight, its failure and offline callbacks would
 * put the previous account's card back into a journal store the auth subscription has just
 * cleared (GOO-556). The drain itself is already owner-safe via `isDrainableBy`; this closes the
 * same gap for the cards.
 *
 * Takes the owner from the caller rather than looking the job up. An earlier version looked it
 * up in `queueRuntime.persistedJobs` and let a missing job through, which a retry defeated: it awaits a
 * persist, a concurrent discard removes the job, and the lookup then found nothing and re-added
 * the previous account's card. Every caller already holds the job it is reporting on.
 *
 * The owner resolves through the merged-owner list (GOO-526). A caller can hold a copy stamped
 * before a proven merge re-owned the take: the worker's copy of the job it held during the merge,
 * or the owner a discard captured before it. The take is the live account's now, and so is its card.
 * Only the card: the drain's ownership checks and every submit keep the job's own `uid`.
 */
export function cardBelongsToActiveSession(ownerUid: TranscriptionJob['uid']): boolean {
  return isDrainableBy({ uid: ownerAfterMerge(ownerUid, queueRuntime.mergedOwners) }, activeUid());
}
