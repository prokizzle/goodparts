/**
 * Deleting one entry everywhere, and checking it is gone (GOO-1040, backend decision 032).
 *
 * The order is the design's two phases, so the recording is never lost while the entry stays:
 *
 *   1. plan       this phone's queue owes nothing for the account and the entry is not running
 *                 (entryDeletePlan.ts). A refusal here sends nothing.
 *   2. begin      begin_entry_delete stamps the entry, which blocks retry and the pipeline, and
 *                 returns its recording's storage key. A refusal here changed nothing the user sees.
 *   3. recording  removed under the owner's own session when the key lies under this account's
 *                 prefix; only the owner may delete there. A key under another prefix (a claimed
 *                 anonymous take) is left for delete_entry to register for the drain. If removing it
 *                 fails, cancel_entry_delete clears the stamp and the entry is kept; the remove may
 *                 still have landed, so nothing says the recording is intact. Storage answering
 *                 without removing anything (absent, or filtered out by its policy) is not a removal:
 *                 the flow goes on, and delete_entry's own re-read of storage decides.
 *   4. delete     delete_entry removes everything in one transaction and re-reads every store. Any
 *                 residue rolls it back: 'kept', the entry stays stamped and can be tried again. A
 *                 refusal (a blocker that appeared since begin, another device's cancel) is passed
 *                 on after cancel_entry_delete clears the stamp, so Retry and re-admit are not left
 *                 blocked. A delete_entry that is missing (PGRST202, or 42883 from a function it
 *                 calls) cannot have committed, so it is handled the same way, as 'unknown_refusal'.
 *                 Storage cannot roll back: a 'kept' or 'refused' after step 3 removed the
 *                 recording says so (`recordingRemoved`), and its copy never says nothing was
 *                 deleted. A delete_entry that throws may have committed, so verify decides.
 *   5. verify     verify_entry_deleted re-reads after the commit. Only its 'deleted' counts as
 *                 deleted. One that throws or is unreadable is 'unknown', never success. Residue
 *                 found then gets one more delete_entry scrub and a second verify.
 *                 A begin refused as 'entry_already_deleted' (an earlier attempt committed but its
 *                 answer was lost) is verified too, so this phone's take is still discarded.
 *   6. locally    only after a confirmed delete: the takes stamped with this entry's id are
 *                 discarded through discardTranscription, which releases the worker and gates Retry
 *                 while it runs. One that is not fully discarded is counted, not hidden. So is
 *                 each take held as 'entry_deleting' with no entry stamped on it, when the entry's
 *                 submit keys are not known: it may be this entry's own, but may be another
 *                 stamped entry's, so it is kept, never discarded. With the keys, a held take the
 *                 server refused for this entry (entryDeleteTakeLink) is settled as Retry would
 *                 settle it now (settleHeldTake: its WAV and record removed, the entry-deleted
 *                 card), and another entry's is left alone.
 *
 * The stamp is never left behind silently. Every path that ends without a delete the flow knows
 * committed (begin threw, delete_entry refused or missing, an 'unknown' result) clears it with
 * cancel_entry_delete, which is safe either way: it takes the account lock, so after a committed
 * delete it answers entry_not_found, and before one the later delete answers delete_not_begun. A
 * 'kept' result keeps its stamp on purpose (decision 032). Every RPC names the account the delete
 * started for, so after an account switch they could only fail: the flow checks the session before
 * each step, stops when it changed, and owes the cancel to that account (oweCancel), which sends it
 * once that session is current again. A cancel that fails is owed the same way. A cancel an earlier
 * attempt owed is taken over (takeOverCancel) only once begin answers 'begun' and re-stamps the entry.
 *
 * Each attempt owns the stamp its begin set (GOO-1050): the runtime binds one stamp token into begin,
 * cancel and oweCancel, so this flow's cancel acts only while no later begin (another phone's, say)
 * has taken the stamp over; it is answered then without clearing anything, and the delete that took
 * over finishes. delete_entry takes no token: this flow may already have removed the recording, so
 * its delete finishes even after a takeover, and the other phone's delete then re-scrubs.
 *
 * Every effect is injected, so the order and every branch are tested without supabase-js, Storage
 * or the queue. Telemetry carries the flow, the entry id and a reason: never content, and never the
 * storage key, which carries the account's uid (GOO-1016).
 */
import type { DiscardOutcome } from './transcriptionDiscard';
import {
  isOwnAudioKey,
  type BeginEntryDeleteAnswer,
  type CancelEntryDeleteAnswer,
  type EntryDeleteAnswer,
} from './entryDeleteAnswer';
import { planEntryDelete, type EntryDeleteQueueSnapshot, type PendingTakeStatuses } from './entryDeletePlan';
import type { EntryTakeKeys } from './entryDeleteTakeLink';
import { isSessionMismatch } from '../supabase/expectedCaller';

/**
 * Thrown by a wrapper when the database has no such RPC yet (PGRST202 / 42883), or when
 * begin_entry_delete is not yet granted to the app's role (42501, refused before its body runs).
 */
export class EntryDeleteUnavailableError extends Error {
  constructor(rpc: string) {
    super(`${rpc} is not available`);
    this.name = 'EntryDeleteUnavailableError';
  }
}

export type EntryDeleteWarning =
  | 'missing_rpc'
  | 'verify_unknown'
  | 'residue'
  | 'local_kept'
  | 'audio_not_removed'
  | 'audio_not_confirmed'
  | 'delete_unanswered'
  | 'session_changed';

export interface EntryDeleteDeps {
  queueSnapshot: () => Promise<EntryDeleteQueueSnapshot>;
  begin: (entryId: string) => Promise<BeginEntryDeleteAnswer>;
  cancel: (entryId: string) => Promise<CancelEntryDeleteAnswer>;
  /** True only when Storage confirms it removed the object. */
  removeOwnAudio: (key: string) => Promise<boolean>;
  deleteEntry: (entryId: string) => Promise<EntryDeleteAnswer>;
  verify: (entryId: string) => Promise<EntryDeleteAnswer>;
  discardJob: (jobId: string) => Promise<DiscardOutcome>;
  /**
   * Settles a take held as 'entry_deleting' for an entry now confirmed deleted, as Retry would.
   * True when nothing of it is left on this phone.
   */
  settleHeldTake: (jobId: string) => Promise<boolean>;
  /** Whether the session the delete started in is still the current one. */
  isCurrent: () => boolean;
  /** Records a cancel_entry_delete this flow could not send, for when its session is current again. */
  oweCancel: (entryId: string) => void;
  /**
   * Called once begin answers 'begun': this attempt's stamp now stands, so a cancel an earlier
   * attempt owed for the entry is this attempt's to clear. Never before: a plan or begin refusal
   * sends nothing, and the earlier stamp still needs that owed cancel.
   */
  takeOverCancel: (entryId: string) => void;
  /** Hides the action for the rest of this run: the database predates the RPCs. */
  markUnavailable: () => void;
  warn: (reason: EntryDeleteWarning) => void;
  reportError: (error: unknown) => void;
}

export interface EntryDeleteRequest {
  entryId: string;
  uid: string | null;
  liveStatus: string;
  /** This phone's pending-take cards, so a refusal can name what clears it. */
  pendingStatuses?: PendingTakeStatuses;
  /** A collection withdrawal stands, so a received or transcribing take is parked, not running. */
  collectionWithdrawn?: boolean;
  /** The entry carries a delete stamp a kept delete left (entries.deleting_at). */
  deleteStamped?: boolean;
  /** The entry's submit keys, which link a held take to it (entryDeleteTakeLink). */
  entryKeys?: EntryTakeKeys;
}

export type EntryDeleteResult =
  /**
   * `recordingRemoved`: step 3 had already removed the recording, which no refusal brings back.
   * `stampCleared`: the refusal came after begin, so the flow sent (or owes) cancel_entry_delete,
   * which may have failed a parked take whose recording is missing (audio_missing).
   */
  | { kind: 'refused'; refusal: string; recordingRemoved: boolean; stampCleared?: true }
  | { kind: 'unavailable' }
  /** Removing the recording failed, so the delete was cancelled. The remove may still have landed. */
  | { kind: 'not_started' }
  /** `stamp`: the attempt's stamp token, which still owns the kept stamp (set by the runtime, GOO-1050). */
  | { kind: 'kept'; answer: EntryDeleteAnswer; recordingRemoved: boolean; stamp?: string }
  /** Confirmed by verify. `localKept` counts this phone's takes for the entry that were not discarded. */
  | { kind: 'deleted'; answer: EntryDeleteAnswer; localKept: number }
  /** Nothing confirmed whether the entry is gone, or the session changed before it could be. */
  | { kind: 'unknown' };

async function queuePlan(request: EntryDeleteRequest, deps: EntryDeleteDeps) {
  let snapshot: EntryDeleteQueueSnapshot;
  try {
    snapshot = await deps.queueSnapshot();
  } catch (e) {
    deps.reportError(e);
    return planEntryDelete({
      ...request,
      jobs: [],
      mergedOwners: [],
      persistedJobsUnreadable: true,
      wavListingUnreadable: true,
      mergedOwnersUnreadable: true,
    });
  }
  return planEntryDelete({ ...request, ...snapshot });
}

/**
 * Clears the stamp, or owes the cancel when it cannot be sent now: the session changed (the call
 * would only fail as session_mismatch) or the call itself failed.
 */
async function clearStamp(entryId: string, deps: EntryDeleteDeps): Promise<void> {
  if (!deps.isCurrent()) {
    deps.oweCancel(entryId);
    return;
  }
  try {
    await deps.cancel(entryId);
  } catch (e) {
    // The session switched after the check: the expected refusal, owed but not reported.
    if (!isSessionMismatch(e)) deps.reportError(e);
    deps.oweCancel(entryId);
  }
}

/** Stops the flow after an account switch: the stamp is owed a cancel, and nothing more is sent. */
async function interrupted(entryId: string, deps: EntryDeleteDeps): Promise<EntryDeleteResult> {
  deps.warn('session_changed');
  await clearStamp(entryId, deps);
  return { kind: 'unknown' };
}

async function begin(entryId: string, deps: EntryDeleteDeps): Promise<BeginEntryDeleteAnswer | null> {
  try {
    return await deps.begin(entryId);
  } catch (e) {
    if (!(e instanceof EntryDeleteUnavailableError)) {
      // begin may have committed with its answer lost: clear a stamp nothing else would.
      await clearStamp(entryId, deps);
      throw e;
    }
    deps.markUnavailable();
    deps.warn('missing_rpc');
    return null;
  }
}

type RecordingRemoval = 'removed' | 'not_removed' | 'not_ours' | 'failed';

/** Removes the recording when it is this account's to remove. */
async function removeRecording(
  request: EntryDeleteRequest,
  key: string | null,
  deps: EntryDeleteDeps,
): Promise<RecordingRemoval> {
  if (key === null || request.uid === null || !isOwnAudioKey(key, request.uid)) return 'not_ours';
  let removed: boolean;
  try {
    removed = await deps.removeOwnAudio(key);
  } catch (e) {
    deps.warn('audio_not_removed');
    deps.reportError(e);
    await clearStamp(request.entryId, deps);
    return 'failed';
  }
  if (removed) return 'removed';
  deps.warn('audio_not_confirmed');
  return 'not_removed';
}

const DELETE_MISSING = 'missing';

/**
 * delete_entry's answer; null when the call threw, since it may have committed and verify decides;
 * or 'missing' when the function (or one it calls) does not exist, which cannot have committed.
 */
async function deleteOrNull(
  entryId: string,
  deps: EntryDeleteDeps,
): Promise<EntryDeleteAnswer | typeof DELETE_MISSING | null> {
  try {
    return await deps.deleteEntry(entryId);
  } catch (e) {
    if (e instanceof EntryDeleteUnavailableError) {
      deps.warn('missing_rpc');
      deps.reportError(e);
      return DELETE_MISSING;
    }
    deps.warn('delete_unanswered');
    deps.reportError(e);
    return null;
  }
}

async function verifyOrNull(entryId: string, deps: EntryDeleteDeps): Promise<EntryDeleteAnswer | null> {
  try {
    return await deps.verify(entryId);
  } catch (e) {
    // Reported as deleteOrNull does: a lost answer and a broken contract read the same to the user,
    // and only the error itself tells them apart.
    deps.warn('verify_unknown');
    deps.reportError(e);
    return null;
  }
}

/** Residue after the commit: one more scrub and a second look. Keeps the first answer if either fails. */
async function rescrub(entryId: string, first: EntryDeleteAnswer, deps: EntryDeleteDeps): Promise<EntryDeleteAnswer> {
  deps.warn('residue');
  try {
    await deps.deleteEntry(entryId);
  } catch (e) {
    deps.reportError(e);
    return first;
  }
  return (await verifyOrNull(entryId, deps)) ?? first;
}

function entryRowRemoved(answer: EntryDeleteAnswer): boolean {
  if (answer.outcome === 'deleted') return true;
  if (answer.outcome !== 'deleted_with_residue') return false;
  return !answer.artifacts.some((a) => a.artifact === 'entry' && a.status === 'not_removed');
}

async function discardStamped(jobIds: readonly string[], deps: EntryDeleteDeps): Promise<number> {
  let kept = 0;
  for (const jobId of jobIds) {
    let outcome: DiscardOutcome;
    try {
      outcome = await deps.discardJob(jobId);
    } catch (e) {
      deps.reportError(e);
      outcome = 'audio-kept';
    }
    if (outcome !== 'discarded') kept += 1;
  }
  return kept;
}

/** Settles each held take of this entry; counts those that left something on this phone. */
async function settleHeld(jobIds: readonly string[], deps: EntryDeleteDeps): Promise<number> {
  let kept = 0;
  for (const jobId of jobIds) {
    let cleared: boolean;
    try {
      cleared = await deps.settleHeldTake(jobId);
    } catch (e) {
      deps.reportError(e);
      cleared = false;
    }
    if (!cleared) kept += 1;
  }
  return kept;
}

/**
 * This phone's takes for the entry: the stamped ones to discard, the held ones known to be this
 * entry's to settle, and the held ones that may be this entry's, which it keeps.
 */
interface LocalTakes {
  stampedJobIds: readonly string[];
  heldJobIds: readonly string[];
  entryHeldJobIds: readonly string[];
}

/** Steps 5 and 6: only a verify that finds the entry row gone counts, and only then is the take discarded. */
async function confirmDeleted(
  entryId: string,
  takes: LocalTakes,
  recordingRemoved: boolean,
  deps: EntryDeleteDeps,
): Promise<EntryDeleteResult> {
  if (!deps.isCurrent()) {
    deps.warn('session_changed');
    return { kind: 'unknown' };
  }
  let verified = await verifyOrNull(entryId, deps);
  if (verified === null) return { kind: 'unknown' };
  if (verified.outcome === 'deleted_with_residue') verified = await rescrub(entryId, verified, deps);
  if (verified.outcome === 'kept') return { kind: 'kept', answer: verified, recordingRemoved };
  if (!entryRowRemoved(verified)) return { kind: 'unknown' };
  const discardKept = await discardStamped(takes.stampedJobIds, deps);
  // Settled only while the session that asked is current: the card it writes is that account's.
  const settleKept = deps.isCurrent()
    ? await settleHeld(takes.entryHeldJobIds, deps)
    : takes.entryHeldJobIds.length;
  const localKept = discardKept + settleKept + takes.heldJobIds.length;
  if (localKept > 0) deps.warn('local_kept');
  return { kind: 'deleted', answer: verified, localKept };
}

const ALREADY_DELETED = 'entry_already_deleted';
const UNKNOWN_REFUSAL = 'unknown_refusal';

export async function runEntryDelete(request: EntryDeleteRequest, deps: EntryDeleteDeps): Promise<EntryDeleteResult> {
  const plan = await queuePlan(request, deps);
  if (!plan.proceed) return { kind: 'refused', refusal: plan.refusal, recordingRemoved: false };

  const begun = await begin(request.entryId, deps);
  if (begun === null) return { kind: 'unavailable' };
  if (begun.outcome === 'refused') {
    if (begun.refusal === ALREADY_DELETED) {
      const confirmed = await confirmDeleted(request.entryId, plan, false, deps);
      if (confirmed.kind === 'deleted') return confirmed;
    }
    return { kind: 'refused', refusal: begun.refusal, recordingRemoved: false };
  }
  deps.takeOverCancel(request.entryId);

  if (!deps.isCurrent()) return interrupted(request.entryId, deps);
  const removal = await removeRecording(request, begun.audioObjectKey, deps);
  if (removal === 'failed') return { kind: 'not_started' };
  const recordingRemoved = removal === 'removed';

  if (!deps.isCurrent()) return interrupted(request.entryId, deps);
  const deleted = await deleteOrNull(request.entryId, deps);
  if (deleted === DELETE_MISSING || deleted?.outcome === 'refused') {
    // Nothing committed: clear the stamp, and still disclose a recording step 3 removed.
    await clearStamp(request.entryId, deps);
    const refusal = deleted === DELETE_MISSING ? UNKNOWN_REFUSAL : (deleted.refusal ?? UNKNOWN_REFUSAL);
    return { kind: 'refused', refusal, recordingRemoved, stampCleared: true };
  }
  if (deleted?.outcome === 'kept') return { kind: 'kept', answer: deleted, recordingRemoved };
  const confirmed = await confirmDeleted(request.entryId, plan, recordingRemoved, deps);
  if (confirmed.kind === 'unknown') await clearStamp(request.entryId, deps);
  return confirmed;
}
