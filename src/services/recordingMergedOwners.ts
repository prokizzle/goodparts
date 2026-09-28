/**
 * AsyncStorage-backed merged take-owner list and queue re-stamp helpers.
 *
 * When an anonymous account's journal merges into a permanent account, takes recorded
 * under the anonymous uid must re-own to the destination without leaking across sessions.
 * Pure list math lives in `mergedTakeOwners.ts`; this module owns the impure edges
 * (read/merge/write the durable list, re-stamp both queue snapshots on the persist chain).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  adoptOwnerlessJobs,
  hasTakeOwner,
  restampMergedSnapshots,
} from './transcriptionQueue';
import { queueRuntime } from './transcriptionQueueRuntime';
import {
  MERGED_TAKE_OWNERS_KEY,
  parseMergedTakeOwners,
  serializeMergedTakeOwners,
  unionMergedTakeOwners,
  withMergedTakeOwner,
  type MergedTakeOwner,
} from './mergedTakeOwners';
import { serializePersist, writePersistedJobs } from './transcriptionPersistence';
import { activeUid } from './transcriptionDrain/activeUid';

/**
 * The owners the queue references, for evicting merged-owner pairs no take needs any more. Null
 * until the startup sweep has read the durable set, and while it is unreadable: nothing is then known
 * to be unreferenced, and a pair evicted on that guess would strand the takes it re-owns.
 */
export function referencedTakeUids(): ReadonlySet<string> | null {
  if (!queueRuntime.persistedJobsLoaded || queueRuntime.persistedJobsUnreadable) return null;
  const uids = [...queueRuntime.persistedJobs, ...queueRuntime.queueState.queue].map((job) => job.uid);
  return new Set(uids.filter(hasTakeOwner));
}

function reportUnreadableMergedOwners(): void {
  Sentry.captureMessage('merged take owners unreadable', {
    level: 'warning',
    tags: { flow: 'readMergedOwners' },
  });
}

/**
 * Reads the stored merged-owner list into memory, keeping every pair memory already has. Run by the
 * startup sweep before its resume, so a take whose re-stamp never reached the durable set before a
 * kill is re-owned on this launch. A failed read leaves memory as it is.
 */
export async function loadMergedOwners(): Promise<void> {
  try {
    const { owners, corrupt } = parseMergedTakeOwners(
      await AsyncStorage.getItem(MERGED_TAKE_OWNERS_KEY),
    );
    // `corrupt` covers a value that would not parse AND one that parsed but lost an entry; either
    // way the list in memory is missing pairs it cannot recover, and the pending-take count reads
    // that list to decide which takes are this account's. Recorded so the count can answer
    // "unknown" instead of quietly treating the gap as "no merges happened" (GOO-591).
    queueRuntime.mergedOwnersUnreadable = corrupt;
    if (corrupt) reportUnreadableMergedOwners();
    queueRuntime.mergedOwners = unionMergedTakeOwners(queueRuntime.mergedOwners, owners, null);
  } catch (e) {
    queueRuntime.mergedOwnersUnreadable = true;
    Sentry.captureException(e, { tags: { flow: 'readMergedOwners' } });
  }
}

/**
 * Makes the merged-owner list in memory durable: reads what is stored, merges memory over it, and
 * writes the union. Serialized on its own chain rather than the queue's, so a sign-in waiting on it
 * never waits behind the drain's queue writes. Resolves true once memory's list is on disk, false
 * when it is not; never rejects.
 *
 * A failed read writes nothing: the stored list may hold pairs this process never loaded, and a write
 * from memory alone would drop them. A stored value the parser could not take back whole — not a
 * list at all, or a list an entry fell out of — is reported and replaced by what it did yield,
 * since what fell out cannot be recovered and keeping it would block every later merge.
 */
export function persistMergedOwners(): Promise<boolean> {
  const run = queueRuntime.mergedOwnersChain.then(writeMergedOwners, writeMergedOwners);
  queueRuntime.mergedOwnersChain = run.catch(() => false);
  return run;
}

async function writeMergedOwners(): Promise<boolean> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(MERGED_TAKE_OWNERS_KEY);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'readMergedOwners' } });
    return false;
  }
  const { owners, corrupt } = parseMergedTakeOwners(raw);
  if (corrupt) reportUnreadableMergedOwners();
  queueRuntime.mergedOwners = unionMergedTakeOwners(queueRuntime.mergedOwners, owners, referencedTakeUids());
  const serialized = serializeMergedTakeOwners(queueRuntime.mergedOwners);
  if (serialized === raw) return true;
  try {
    await AsyncStorage.setItem(MERGED_TAKE_OWNERS_KEY, serialized);
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'writeMergedOwners' } });
    return false;
  }
}

/**
 * Records a proven merge pair in memory. Returns false when the pair conflicts with a recorded
 * merge (one destination per source, one hop). Does not persist or re-stamp the queue — callers
 * run {@link persistMergedOwners} and resume after a true result.
 */
export function recordMergedTakeOwner(owner: MergedTakeOwner): boolean {
  const next = withMergedTakeOwner(queueRuntime.mergedOwners, owner, referencedTakeUids());
  if (!next.some((listed) => listed.from === owner.from && listed.to === owner.to)) {
    Sentry.captureMessage('merged take owner conflicts with a recorded merge', {
      level: 'warning',
      tags: { flow: 'mergedTakeOwner' },
    });
    return false;
  }
  queueRuntime.mergedOwners = next;
  return true;
}

/**
 * One persist-chain op: re-stamp both queue snapshots through the merged-owner list, then, for a
 * resume, adopt ownerless jobs for `uid` while it is still the live account. Run on the chain so a
 * write that lands meanwhile (a stop's add, a submitted mark) is not overwritten by an older
 * snapshot. Writes nothing when nothing changed.
 *
 * A failed write keeps the re-stamp in memory, where the drain needs it and every later write carries
 * it to disk, and undoes only the adoption, as before. A relaunch re-stamps again from the stored list.
 */
export async function restampAndAdopt(uid: string | null): Promise<void> {
  const restamped = restampMergedSnapshots(queueRuntime.queueState, queueRuntime.persistedJobs, queueRuntime.mergedOwners);
  queueRuntime.queueState = restamped.queue;
  const next =
    uid !== null && activeUid() === uid
      ? adoptOwnerlessJobs(restamped.persisted, uid)
      : restamped.persisted;
  if (next === queueRuntime.persistedJobs) return;
  queueRuntime.persistedJobs = next;
  if (!(await writePersistedJobs(next))) queueRuntime.persistedJobs = restamped.persisted;
}

/** Re-stamp and adopt ownerless jobs on the queue persist chain (session resume entry point). */
export function restampAndAdoptOnPersistChain(uid: string | null): Promise<void> {
  return serializePersist(() => restampAndAdopt(uid));
}
