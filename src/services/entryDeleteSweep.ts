/**
 * The launch sweep for single-entry delete stamps left behind (GOO-1040, decision 038).
 *
 * A stamp (entries.deleting_at) defers every model job for the account (PR 2), yet nothing in the
 * app resolved one it left: a 'kept' answer keeps its stamp on purpose, and a cancel this phone
 * could not send is owed only until it is (entryDeleteOwedCancels). So, once per session, after the
 * journal has loaded and while no delete runs on this phone for the account, this sends the owed
 * cancels, then takes each of the account's stamped entries whose stamp is older than the grace:
 *
 *   1. the user's intent first: the full delete runs again, once (entryDeleteFlow through the store,
 *      the held-take settle on a confirmed delete included);
 *   2. only if that was kept or refused by the server with the stamp still standing, the stamp is
 *      cancelled, so the entry shows normally with Delete offered. A flow that already cleared or
 *      owes the stamp (not_started, unknown, a refusal with stampCleared) gets no second cancel, nor
 *      does one that threw: a begin that threw has cancelled under its token already, and a throw
 *      before begin sent nothing, so its stamp waits for the next sweep or the backend's backstop. A refusal from this phone's own plan sent nothing and may come only from timing (at
 *      launch the pending-take cards can arrive after the journal), so the entry is deferred: its
 *      stamp stands, and a later load of the session sweeps again.
 *
 * Stamp ownership (GOO-1050): the re-run's begin takes the stamp over under its own token, so a
 * kept re-run is cancelled under that token and never clears a stamp another phone took over
 * since. A re-run whose begin refused owns nothing, and its stamp is cancelled with no token: begin
 * refuses for a blocker (entry_in_flight) that delete_entry re-checks, so a delete still under way
 * on another phone would be refused by it as well. A re-run that threw gets no cancel of its own: a
 * cancel owed with no token outlives the moment it was meant for, and a flush could send it after
 * another phone's begin had taken the stamp over.
 *
 * The grace counts from the stamp's latest begin (GOO-1052). deleting_at keeps the first begin's
 * time, which the backend's 24 h backstop and its 48 h cap count from (GOO-1050), so a kept delete
 * the user began again on an old stamp would already read as past the grace, and the sweep would
 * cancel the stamp the user just left to retry. The server records each begin's time beside the
 * stamp (entry_delete_latest_begins), and the backstop's own grace counts from it the same way; a
 * database without that read counts from deleting_at, as before.
 *
 * Entries run one at a time, oldest stamp first, each at most once a sweep. The list is read again
 * before each, so a delete begun while the sweep worked through earlier entries (here or on another
 * phone) is seen with its fresh begin, and an entry no longer stamped is passed over. One a delete
 * on this phone is running is skipped, and the sweep stops once the account is no longer current; a cancel it cannot send then is owed
 * to that account. Missing RPCs stop it at once. No prompt and no copy: results reach the user only
 * through the journal reloads the store already does. Breadcrumbs carry an outcome and an entry id.
 *
 * Clock: deleting_at is the server's clock and the comparison is the device's. No cheap server
 * "now" exists, so a stamp is due only when the device reads it as older than the grace plus an
 * allowance for skew. A device running slow only sweeps later (the backend's 24h backstop bounds
 * that); one running fast by more than the allowance could sweep a stamp younger than 10 minutes,
 * which matters only for another phone's live delete (this phone's own are skipped): the re-run's
 * begin then takes that stamp over, and whichever delete gets there first finishes it.
 */
import type { EntryDeleteResult } from './entryDeleteFlow';
import { isPlanRefusal } from './entryDeletePlan';
import type { EntryTakeKeys } from './entryDeleteTakeLink';

/** How long a stamp is left to the delete that set it before the sweep takes it over. */
export const ENTRY_DELETE_SWEEP_GRACE_MS = 10 * 60 * 1000;
/** Device-clock skew tolerated on top of the grace before a server stamp reads as due. */
export const ENTRY_DELETE_SWEEP_SKEW_ALLOWANCE_MS = 5 * 60 * 1000;

export interface StampedEntry {
  id: string;
  status: string;
  deletingAt: Date;
  /** The stamp's latest begin, when the server answers it (GOO-1052). */
  lastBegunAt?: Date;
  entryKeys?: EntryTakeKeys;
}

export type EntryDeleteSweepBreadcrumb =
  | 'deleted'
  | 'cancelled'
  | 'cleared_by_flow'
  | 'threw'
  | 'deferred'
  | 'skipped_in_flight'
  | 'unavailable';

export interface EntryDeleteSweepDeps {
  /** The account's stamped entries, read from the server, again before each entry. */
  loadStamped: () => Promise<StampedEntry[]>;
  /** Whether the session the sweep started in is still current. */
  isCurrent: () => boolean;
  /** Whether a delete of this entry is running on this phone. */
  isInFlight: (entryId: string) => boolean;
  now: () => number;
  /** The full delete, run again (the store's deleteEntry). */
  redelete: (entry: StampedEntry) => Promise<EntryDeleteResult>;
  /** Records a cancel for this account under a stamp token (null: none), durably (entryDeleteOwedCancels). */
  oweCancel: (entryId: string, stamp: string | null) => void;
  /** Sends this account's owed cancels, and reloads what they changed. Never rejects. */
  sendOwedCancels: () => Promise<void>;
  breadcrumb: (outcome: EntryDeleteSweepBreadcrumb, entryId: string) => void;
  reportError: (error: unknown) => void;
}

/** Due once the stamp and its latest begin are both older than the grace. */
export function isSweepDue(entry: Pick<StampedEntry, 'deletingAt' | 'lastBegunAt'>, nowMs: number): boolean {
  const since = Math.max(entry.deletingAt.getTime(), entry.lastBegunAt?.getTime() ?? Number.NEGATIVE_INFINITY);
  return nowMs - since >= ENTRY_DELETE_SWEEP_GRACE_MS + ENTRY_DELETE_SWEEP_SKEW_ALLOWANCE_MS;
}

type AfterRedelete = 'done' | 'cancel' | 'defer' | 'stop';

/** What a re-run's result leaves to do. */
function afterRedelete(result: EntryDeleteResult): AfterRedelete {
  switch (result.kind) {
    case 'deleted':
    case 'not_started':
    case 'unknown':
      return 'done';
    case 'unavailable':
      return 'stop';
    case 'kept':
      return 'cancel';
    case 'refused':
      if (result.stampCleared) return 'done';
      return isPlanRefusal(result.refusal) ? 'defer' : 'cancel';
  }
}

function breadcrumbFor(result: EntryDeleteResult): EntryDeleteSweepBreadcrumb {
  return result.kind === 'deleted' ? 'deleted' : 'cleared_by_flow';
}

async function cancelStamp(entryId: string, stamp: string | null, deps: EntryDeleteSweepDeps): Promise<void> {
  deps.oweCancel(entryId, stamp);
  deps.breadcrumb('cancelled', entryId);
  if (deps.isCurrent()) await deps.sendOwedCancels();
}

/** Re-runs one entry's delete, then cancels its stamp if that did not resolve it. */
async function sweepOne(entry: StampedEntry, deps: EntryDeleteSweepDeps): Promise<'next' | 'deferred' | 'stop'> {
  let result: EntryDeleteResult;
  try {
    result = await deps.redelete(entry);
  } catch (e) {
    // No cancel here (GOO-1050): see the module doc.
    deps.reportError(e);
    deps.breadcrumb('threw', entry.id);
    return 'next';
  }
  const next = afterRedelete(result);
  if (next === 'stop') {
    deps.breadcrumb('unavailable', entry.id);
    return 'stop';
  }
  if (next === 'defer') {
    deps.breadcrumb('deferred', entry.id);
    return 'deferred';
  }
  if (next === 'cancel') await cancelStamp(entry.id, result.kind === 'kept' ? (result.stamp ?? null) : null, deps);
  else deps.breadcrumb(breadcrumbFor(result), entry.id);
  return 'next';
}

/** The oldest due stamp not yet taken this sweep, from a fresh read; null when none is left. */
async function nextDue(deps: EntryDeleteSweepDeps, taken: ReadonlySet<string>): Promise<StampedEntry | null> {
  const stamped = await deps.loadStamped();
  const nowMs = deps.now();
  const due = stamped
    .filter((entry) => !taken.has(entry.id) && isSweepDue(entry, nowMs))
    .sort((a, b) => a.deletingAt.getTime() - b.deletingAt.getTime());
  return due[0] ?? null;
}

/** 'deferred' when an entry was left for a later sweep of the session (a plan refusal). */
export async function sweepStampedEntries(deps: EntryDeleteSweepDeps): Promise<'done' | 'deferred'> {
  let taken: ReadonlySet<string> = new Set();
  let deferred = false;
  while (deps.isCurrent()) {
    let entry: StampedEntry | null;
    try {
      entry = await nextDue(deps, taken);
    } catch (e) {
      deps.reportError(e);
      break;
    }
    if (entry === null || !deps.isCurrent()) break;
    taken = new Set([...taken, entry.id]);
    if (deps.isInFlight(entry.id)) {
      deps.breadcrumb('skipped_in_flight', entry.id);
      continue;
    }
    const outcome = await sweepOne(entry, deps);
    if (outcome === 'stop') break;
    if (outcome === 'deferred') deferred = true;
  }
  return deferred ? 'deferred' : 'done';
}

export interface EntryDeleteSweepSession {
  uid: string;
  /** The session epoch: a new sign-in or account switch sweeps again; a foreground reload does not. */
  epoch: number;
}

export interface EntryDeleteSweepRunDeps extends EntryDeleteSweepDeps {
  /** Whether any delete runs on this phone for the account. */
  anyInFlight: () => boolean;
  /** Reads the owed cancels persisted by an earlier launch and sends this account's. */
  drainOwedCancels: () => Promise<void>;
}

let running: ReadonlySet<string> = new Set();
let swept: ReadonlySet<string> = new Set();

/**
 * Runs the sweep once per session, or again on a later load when it deferred an entry. Skipped while a sweep for the account is running (a foreground
 * reload during one), or while a delete runs on this phone (a later load tries again, the session
 * not used up). Never rejects.
 */
export async function runEntryDeleteSweep(
  session: EntryDeleteSweepSession,
  deps: EntryDeleteSweepRunDeps,
): Promise<'ran' | 'skipped'> {
  const key = `${session.uid}\u0000${session.epoch}`;
  if (swept.has(key) || running.has(session.uid) || deps.anyInFlight()) return 'skipped';
  swept = new Set([...swept, key]);
  running = new Set([...running, session.uid]);
  try {
    await deps.drainOwedCancels();
    // A deferred entry frees the session again, so a later load (the cards in by then) retries it.
    if (deps.isCurrent() && (await sweepStampedEntries(deps)) === 'deferred') {
      swept = new Set([...swept].filter((k) => k !== key));
    }
  } catch (e) {
    deps.reportError(e);
  } finally {
    running = new Set([...running].filter((uid) => uid !== session.uid));
  }
  return 'ran';
}
