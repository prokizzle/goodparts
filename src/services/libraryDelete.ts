/**
 * Deleting parts and people and checking each went (GOO-1041): person detail's Delete Person and
 * the review after a single-entry delete both run through here.
 *
 * The check is the authority, not the delete's answer. Each delete is sent in turn; then one read
 * asks which of them still exist. A row the read no longer finds is counted deleted even when its
 * delete threw (an answer lost after the server committed); a row it still finds is a failure even
 * when its delete answered. A read that fails counts every one as a failure: nothing unconfirmed
 * is reported gone.
 *
 * The deletes do not reload the store one by one: a batch reloads once, after, through
 * reloadAfterLibraryDelete, which is bounded so a stalled reload never holds the caller busy.
 *
 * A database without delete_person is not a failure: that person is left alone, counted as
 * unavailable, and the flag that hides the action is set. Nothing about it is shown.
 */
import { itemCandidates, type ReviewCandidates, type ReviewItemKind } from './entryDeleteReview';
import { markPersonDeleteUnavailable, PersonDeleteUnavailableError } from './personDeleteAvailability';
import { RELOAD_TIMEOUT_MS, withStoreTimeout } from '../store/journalStoreHelpers';

export interface LibraryItemRef {
  kind: ReviewItemKind;
  id: string;
}

export interface LibraryDeleteDeps {
  deletePart: (id: string) => Promise<void>;
  deletePerson: (id: string) => Promise<void>;
  /** Which of these still exist on the server. Throws when it cannot say. */
  readRemaining: (candidates: ReviewCandidates) => Promise<ReviewCandidates>;
  /** The store's reload, run once after a batch by reloadAfterLibraryDelete. */
  reload: () => Promise<void>;
}

export interface LibraryDeleteOutcome {
  /** Confirmed gone by the read. */
  deleted: number;
  /** Still there, or not confirmed gone. */
  failed: number;
  /** People not attempted: the database has no delete_person yet. */
  unavailable: number;
  /** What the deletes and the read threw, for the caller to report. The counts already reflect them. */
  errors: unknown[];
}

/** Sends one delete. False when it was not sent because delete_person is missing. Any other error
 *  is kept for the caller to report, and the read decides what it meant. */
async function sendDelete(item: LibraryItemRef, deps: LibraryDeleteDeps, errors: unknown[]): Promise<boolean> {
  try {
    await (item.kind === 'part' ? deps.deletePart(item.id) : deps.deletePerson(item.id));
  } catch (e) {
    if (e instanceof PersonDeleteUnavailableError) {
      markPersonDeleteUnavailable();
      return false;
    }
    errors.push(e);
  }
  return true;
}

function remainingCount(attempted: readonly LibraryItemRef[], remaining: ReviewCandidates): number {
  const parts = new Set(remaining.partIds);
  const persons = new Set(remaining.personIds);
  return attempted.filter((item) => (item.kind === 'part' ? parts : persons).has(item.id)).length;
}

export async function deleteLibraryItems(
  items: readonly LibraryItemRef[],
  deps: LibraryDeleteDeps,
): Promise<LibraryDeleteOutcome> {
  const attempted: LibraryItemRef[] = [];
  const errors: unknown[] = [];
  // In turn, not in parallel, and with no reload between them: the caller reloads once after.
  for (const item of items) {
    if (await sendDelete(item, deps, errors)) attempted.push(item);
  }
  const unavailable = items.length - attempted.length;
  if (attempted.length === 0) return { deleted: 0, failed: 0, unavailable, errors };
  let failed: number;
  try {
    failed = remainingCount(
      attempted,
      await deps.readRemaining(itemCandidates(attempted)),
    );
  } catch (e) {
    errors.push(e);
    failed = attempted.length;
  }
  return { deleted: attempted.length - failed, failed, unavailable, errors };
}

/**
 * The one reload after a batch, bounded by the store's reload deadline so a stalled reload cannot
 * leave the caller waiting. Answers what it threw (the timeout included) for the caller to report,
 * or null. The deletes and their check have already decided the outcome; this only refreshes lists.
 */
export async function reloadAfterLibraryDelete(deps: Pick<LibraryDeleteDeps, 'reload'>): Promise<unknown> {
  try {
    await withStoreTimeout(deps.reload(), RELOAD_TIMEOUT_MS, 'Library reload timed out');
    return null;
  } catch (e) {
    return e;
  }
}

type StoreDelete = (id: string, expectedUid?: string | null, options?: { reload?: boolean }) => Promise<void>;

/** The store's two deletes and the server read, bound to the account the delete was offered to. */
export function libraryDeleteDeps(
  actions: {
    deletePart: StoreDelete;
    deletePerson: StoreDelete;
    loadAll: () => Promise<void>;
  },
  expectedUid: string | null,
  read: (candidates: ReviewCandidates, expectedUid: string | null) => Promise<ReviewCandidates>,
): LibraryDeleteDeps {
  return {
    // Each send checks the session first: the deletes run in turn, so an account switch partway
    // must stop the rest rather than send them under the new account.
    deletePart: (id) => actions.deletePart(id, expectedUid, { reload: false }),
    deletePerson: (id) => actions.deletePerson(id, expectedUid, { reload: false }),
    readRemaining: (candidates) => read(candidates, expectedUid),
    reload: () => actions.loadAll(),
  };
}
