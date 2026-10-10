/**
 * A take parked by a GoodParts collection withdrawal (GOO-1040, decision 032 step 1).
 *
 * A withdrawal stops the pipeline before the provider: a take still `received`, or `transcribing`
 * and never sent, stays at that status with its job released to `pending` for as long as the
 * withdrawal stands. Its status reads as running, but nothing runs it, and begin_entry_delete
 * stamps it rather than answer entry_in_flight. So the app offers and plans the delete for such a
 * take, and leaves to begin the one case it cannot see: a take at that status that is really
 * running answers entry_in_flight, whose copy is the same "still being processed" line.
 *
 * A take whose delete was answered 'kept' keeps begin's stamp (entries.deleting_at), and its status
 * is frozen while the stamp stands. Begin stamps only an entry that is not in flight, so once no
 * withdrawal stands a stamped entry is a retry of that delete whatever its status reads: after a
 * reinstatement it still reads as running, though nothing will run it (backend decision 032,
 * *Parked takes*). While a withdrawal stands, the parked rule above decides, as before.
 *
 * Pure, so the plan can use it without loading Sentry or the Supabase client;
 * collectionWithdrawnFor (entryDeleteWithdrawal.ts) reads the withdrawal.
 */
import { isRunningStatus } from '../data/pipelineUtils';

/** The statuses a collection withdrawal can hold a take at. Every later stage has been sent. */
const WITHDRAWAL_PARKABLE_STATUSES: ReadonlySet<string> = new Set(['received', 'transcribing']);

export function isWithdrawalParkable(status: string): boolean {
  return WITHDRAWAL_PARKABLE_STATUSES.has(status);
}

/** Whether an entry at `status` is held by a withdrawal rather than being processed. */
export function isParkedByWithdrawal(status: string, collectionWithdrawn: boolean): boolean {
  return collectionWithdrawn && isWithdrawalParkable(status);
}

export interface RunningDeleteContext {
  /** A collection withdrawal stands for the account. */
  collectionWithdrawn: boolean;
  /** The entry carries a delete stamp (entries.deleting_at). */
  stamped: boolean;
}

/**
 * Whether an entry whose status reads as running may still be deleted: a take a withdrawal parks,
 * or a stamped entry once no withdrawal stands (a retry of a kept delete).
 */
export function deletableWhileRunning(status: string, context: RunningDeleteContext): boolean {
  if (isParkedByWithdrawal(status, context.collectionWithdrawn)) return true;
  return context.stamped && !context.collectionWithdrawn;
}

/** Whether deletableWhileRunning needs the withdrawal read: never for a settled entry. */
export function needsWithdrawalAnswer(status: string, stamped: boolean): boolean {
  return isWithdrawalParkable(status) || (stamped && isRunningStatus(status));
}
