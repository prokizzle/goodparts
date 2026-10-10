/**
 * cancel_entry_delete calls a single-entry delete could not send (GOO-1040).
 *
 * Every delete RPC names the account the delete started for. When the session changes mid-flow,
 * or the cancel itself fails, the stamp on that account's entry would stay (it blocks Retry and
 * re-analysis until the entry is deleted again). The flow records the cancel here instead, and the
 * store sends it on the next journal load under that account (flushOwedEntryDeleteCancels).
 *
 * Durable: every change is written to AsyncStorage (OWED_CANCELS_KEY, one list per account), and
 * a launch reads it back (hydrateOwedEntryDeleteCancels) before the first flush, so a relaunch no
 * longer forgets what is owed; the launch sweep (entryDeleteSweep) sends them first. Nothing is
 * written until the store has been read, and nothing after a read that failed: a write from memory
 * alone would drop what the unread store holds (as recordingMergedOwners). Memory then works as it
 * always did, for that process.
 * A new delete of the same entry takes the cancel over (forgetOwedEntryDeleteCancel) once its begin
 * answers 'begun', so a later flush never clears the stamp that delete is relying on. A flush already
 * under way checks each entry again just before its cancel, and skips one a new delete has taken over
 * or is running; a new delete waits for a cancel already on its way for its entry before it stamps
 * (settleEntryDeleteCancel). A cancel that fails is owed again even while a new delete waits on it:
 * that delete may be refused before begin, and only its 'begun' takes the cancel over.
 *
 * A proven merge moves an anonymous account's owed cancels to the account its journal merged into
 * (reownOwedEntryDeleteCancels): claim_anonymous_data moves the stamped entry with the rest, and the
 * anonymous account is never current again, so its cancel would otherwise never be sent.
 */
import * as Sentry from '@sentry/react-native';
import { isEntryDeleteInFlight } from './entryDeleteInFlight';
import { isSessionMismatch } from '../supabase/expectedCaller';
import type { MergedTakeOwner } from './mergedTakeOwners';

export const OWED_CANCELS_KEY = 'goodparts.entryDeleteOwedCancels.v1';

let owed: ReadonlyMap<string, ReadonlySet<string>> = new Map();
/** 'unread' until the store is read; 'readable' lets writes through; 'unreadable' never does. */
let storeState: 'unread' | 'readable' | 'unreadable' = 'unread';
type OwedMap = ReadonlyMap<string, ReadonlySet<string>>;
/** Changes made before the launch's read, replayed onto the stored list once it is read. */
let beforeRead: ReadonlyArray<(map: OwedMap) => OwedMap> = [];
let hydration: Promise<void> | null = null;
let writes: Promise<void> = Promise.resolve();

/**
 * Required when used, inside the callers' try, as analyticsOnce does: a storage module that fails to
 * load (a test environment with no native module) is one more storage failure, never a crash at
 * import for the store that imports this module.
 */
function storage(): typeof import('@react-native-async-storage/async-storage').default {
  return (require('@react-native-async-storage/async-storage') as typeof import('@react-native-async-storage/async-storage')).default;
}

function reportStorage(error: unknown): void {
  Sentry.captureException(error, { tags: { flow: 'entryDeleteOwedCancels' } });
}

/** The stored lists, keeping only string ids under each account; throws on a value that is not one. */
function parseStored(raw: string | null): Map<string, Set<string>> {
  if (raw === null) return new Map();
  const value: unknown = JSON.parse(raw);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('owed entry delete cancels: stored value is not an object');
  }
  const lists = Object.entries(value as Record<string, unknown>).map(([uid, ids]) => {
    const kept = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    return [uid, new Set(kept)] as const;
  });
  return new Map(lists.filter(([, ids]) => ids.size > 0));
}

function serialize(): string {
  return JSON.stringify(Object.fromEntries([...owed].map(([uid, ids]) => [uid, [...ids]])));
}

/** Writes memory to the store, in order, once it has been read. Never rejects. */
function persist(): void {
  if (storeState !== 'readable') return;
  writes = writes.then(async () => {
    try {
      await storage().setItem(OWED_CANCELS_KEY, serialize());
    } catch (e) {
      reportStorage(e);
    }
  });
}

/** Resolves once every write asked for so far has settled. */
export function owedEntryDeleteCancelsWritten(): Promise<void> {
  return writes;
}

/**
 * Reads the cancels an earlier launch owed into memory, replays the changes made before the read on
 * top, then writes the result. Once per process; never rejects. A value that cannot be read is reported, and
 * then nothing is written over it.
 */
export function hydrateOwedEntryDeleteCancels(): Promise<void> {
  hydration ??= (async () => {
    try {
      const stored: OwedMap = parseStored(await storage().getItem(OWED_CANCELS_KEY));
      // Every change made meanwhile (owe, forget, a merge's re-own) applies on top, in order, so a
      // cancel forgotten before the read stays forgotten and a re-own moves the stored ones too.
      owed = beforeRead.reduce((map, change) => change(map), stored);
      beforeRead = [];
      storeState = 'readable';
      persist();
    } catch (e) {
      beforeRead = [];
      storeState = 'unreadable';
      reportStorage(e);
    }
  })();
  return hydration;
}
/** Cancels a flush has sent and not yet heard back from, by account and entry. */
let sending: ReadonlyMap<string, Promise<void>> = new Map();

function sendingKey(uid: string, entryId: string): string {
  return `${uid}\u0000${entryId}`;
}

function withEntriesIn(map: OwedMap, uid: string, entries: ReadonlySet<string>): OwedMap {
  const next = new Map(map);
  if (entries.size === 0) next.delete(uid);
  else next.set(uid, entries);
  return next;
}

function idsIn(map: OwedMap, uid: string): string[] {
  return [...(map.get(uid) ?? [])];
}

/** Applies a change to memory, writes it, and keeps it for the read's replay while that is due. */
function change(apply: (map: OwedMap) => OwedMap): void {
  if (storeState === 'unread') beforeRead = [...beforeRead, apply];
  owed = apply(owed);
  persist();
}

export function owedEntryDeleteCancels(uid: string): string[] {
  return [...(owed.get(uid) ?? [])];
}

export function oweEntryDeleteCancel(uid: string, entryId: string): void {
  change((map) => withEntriesIn(map, uid, new Set([...idsIn(map, uid), entryId])));
}

export function forgetOwedEntryDeleteCancel(uid: string, entryId: string): void {
  change((map) => withEntriesIn(map, uid, new Set(idsIn(map, uid).filter((id) => id !== entryId))));
}

/** Moves every cancel `owner.from` owes to `owner.to`, the account a proven merge moved its entries into. */
export function reownOwedEntryDeleteCancels(owner: MergedTakeOwner): void {
  change((map) => {
    const moved = idsIn(map, owner.from);
    if (moved.length === 0) return map;
    const without = withEntriesIn(map, owner.from, new Set());
    return withEntriesIn(without, owner.to, new Set([...idsIn(without, owner.to), ...moved]));
  });
}

/**
 * Resolves once no cancel for this entry is on its way. Never rejects. It waits for the launch's read
 * of the stored cancels first, starting it if nothing has: a flush waiting on the same read resumes
 * before this does, so a cancel it then sends is seen here.
 */
export async function settleEntryDeleteCancel(uid: string, entryId: string): Promise<void> {
  await hydrateOwedEntryDeleteCancels();
  await (sending.get(sendingKey(uid, entryId)) ?? Promise.resolve());
}

async function sendOne(uid: string, entryId: string, cancel: (entryId: string) => Promise<unknown>): Promise<unknown> {
  const key = sendingKey(uid, entryId);
  const sent = cancel(entryId);
  const settled = sent.then(
    () => undefined,
    () => undefined,
  );
  sending = new Map([...sending, [key, settled]]);
  try {
    return await sent;
  } finally {
    const next = new Map(sending);
    next.delete(key);
    sending = next;
  }
}

/**
 * Sends this account's owed cancels. Each entry is checked again just before its cancel: one a new
 * delete took over (no longer owed) or is running is skipped. One that fails is owed again (and is
 * reported, unless it was refused as session_mismatch after an account switch), even when
 * a new delete of it has started meanwhile (it takes the cancel over only once it has begun). Never
 * throws. Resolves true when any cancel went through, so the caller can reload what it changed.
 * The first flush of a launch reads the stored cancels first.
 */
export async function flushOwedEntryDeleteCancels(
  uid: string,
  cancel: (entryId: string) => Promise<unknown>,
  reportError: (error: unknown) => void,
): Promise<boolean> {
  // A launch reads what an earlier one owed first. Awaited only until it has run, so a flush in a
  // hydrated process starts its cancels at once (settleEntryDeleteCancel relies on that).
  if (storeState === 'unread') await hydrateOwedEntryDeleteCancels();
  const entryIds = owedEntryDeleteCancels(uid);
  let anySent = false;
  for (const entryId of entryIds) {
    if (!owedEntryDeleteCancels(uid).includes(entryId) || isEntryDeleteInFlight(uid, entryId)) continue;
    forgetOwedEntryDeleteCancel(uid, entryId);
    try {
      await sendOne(uid, entryId, cancel);
      anySent = true;
    } catch (e) {
      // A cancel naming its own account, sent after a switch, is refused as session_mismatch: the
      // expected answer, so it is owed again for that account and not reported.
      if (!isSessionMismatch(e)) reportError(e);
      oweEntryDeleteCancel(uid, entryId);
    }
  }
  return anySent;
}
