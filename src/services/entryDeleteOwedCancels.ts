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
 *
 * Each cancel is owed under the stamp token of the attempt that owed it (GOO-1050), so it clears only
 * a stamp that attempt's begin set; another phone's later begin has taken the stamp over, and its
 * delete is left to finish. An entry can be owed under several tokens: a later attempt whose begin
 * never reached the server owes its own, while only the earlier one still owns the stamp. Each is
 * sent (a superseded one changes nothing), and only a begin that answers 'begun' forgets them all.
 * Stored as one {entryId, stamp} per token; a cancel with no token is stored as the bare id, the
 * form builds before GOO-1050 wrote, and is sent without one. A rollback to such a build drops the
 * tokened ones from the list; its launch sweep, which cancels without a token, still clears them.
 */
import * as Sentry from '@sentry/react-native';
import { isEntryDeleteInFlight } from './entryDeleteInFlight';
import { isSessionMismatch } from '../supabase/expectedCaller';
import type { MergedTakeOwner } from './mergedTakeOwners';

export const OWED_CANCELS_KEY = 'goodparts.entryDeleteOwedCancels.v1';

/** Each owed entry's stamp tokens, null for a cancel owed with none. */
type OwedEntries = ReadonlyMap<string, ReadonlySet<string | null>>;
type OwedMap = ReadonlyMap<string, OwedEntries>;
let owed: OwedMap = new Map();
/** 'unread' until the store is read; 'readable' lets writes through; 'unreadable' never does. */
let storeState: 'unread' | 'readable' | 'unreadable' = 'unread';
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

/** One stored element: a bare id (no token) or {entryId, stamp}; null for anything else. */
function parseOwed(item: unknown): readonly [string, string | null] | null {
  if (typeof item === 'string') return [item, null];
  if (typeof item !== 'object' || item === null) return null;
  const { entryId, stamp } = item as { entryId?: unknown; stamp?: unknown };
  if (typeof entryId !== 'string' || (typeof stamp !== 'string' && stamp !== null)) return null;
  return [entryId, stamp];
}

/** The stored lists, keeping only readable elements under each account; throws on a value that is not one. */
function parseStored(raw: string | null): Map<string, OwedEntries> {
  if (raw === null) return new Map();
  const value: unknown = JSON.parse(raw);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('owed entry delete cancels: stored value is not an object');
  }
  const lists = Object.entries(value as Record<string, unknown>).map(([uid, items]) => {
    const kept = Array.isArray(items) ? items.map(parseOwed).filter((e) => e !== null) : [];
    return [uid, kept.reduce<OwedEntries>((map, [entryId, stamp]) => withToken(map, entryId, stamp), new Map())] as const;
  });
  return new Map(lists.filter(([, entries]) => entries.size > 0));
}

function serialize(): string {
  return JSON.stringify(
    Object.fromEntries(
      [...owed].map(([uid, entries]) => [
        uid,
        [...entries].flatMap(([entryId, stamps]) =>
          [...stamps].map((stamp) => (stamp === null ? entryId : { entryId, stamp })),
        ),
      ]),
    ),
  );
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

function withEntriesIn(map: OwedMap, uid: string, entries: OwedEntries): OwedMap {
  const next = new Map(map);
  if (entries.size === 0) next.delete(uid);
  else next.set(uid, entries);
  return next;
}

function entriesIn(map: OwedMap, uid: string): OwedEntries {
  return map.get(uid) ?? new Map();
}

/** The entries with one more token owed for `entryId`. */
function withToken(entries: OwedEntries, entryId: string, stamp: string | null): OwedEntries {
  return new Map([...entries, [entryId, new Set([...(entries.get(entryId) ?? []), stamp])]]);
}

/** Applies a change to memory, writes it, and keeps it for the read's replay while that is due. */
function change(apply: (map: OwedMap) => OwedMap): void {
  if (storeState === 'unread') beforeRead = [...beforeRead, apply];
  owed = apply(owed);
  persist();
}

export function owedEntryDeleteCancels(uid: string): string[] {
  return [...(owed.get(uid)?.keys() ?? [])];
}

/** Owes a cancel under the attempt's stamp token, beside any other token the entry is owed under. */
export function oweEntryDeleteCancel(uid: string, entryId: string, stamp: string | null = null): void {
  change((map) => withEntriesIn(map, uid, withToken(entriesIn(map, uid), entryId, stamp)));
}

/** Forgets every token owed for the entry: a begin that answered 'begun' has taken the stamp over. */
export function forgetOwedEntryDeleteCancel(uid: string, entryId: string): void {
  change((map) => withEntriesIn(map, uid, new Map([...entriesIn(map, uid)].filter(([id]) => id !== entryId))));
}

/** Moves every cancel `owner.from` owes to `owner.to`, the account a proven merge moved its entries into. */
export function reownOwedEntryDeleteCancels(owner: MergedTakeOwner): void {
  change((map) => {
    const moved = entriesIn(map, owner.from);
    if (moved.size === 0) return map;
    const without = withEntriesIn(map, owner.from, new Map());
    const merged = [...moved].reduce(
      (entries, [entryId, stamps]) => [...stamps].reduce((acc, stamp) => withToken(acc, entryId, stamp), entries),
      entriesIn(without, owner.to),
    );
    return withEntriesIn(without, owner.to, merged);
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

/** cancel_entry_delete for one entry, under the stamp token it is owed with (null: none). */
export type OwedCancelSender = (entryId: string, stamp: string | null) => Promise<unknown>;

async function sendOne(uid: string, entryId: string, stamp: string | null, cancel: OwedCancelSender): Promise<unknown> {
  const key = sendingKey(uid, entryId);
  const sent = cancel(entryId, stamp);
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
 * throws. Resolves the entries whose cancel went through, each once, so the caller can reload what
 * it changed, an entry held outside the feed included (GOO-1053).
 * The first flush of a launch reads the stored cancels first.
 */
export async function flushOwedEntryDeleteCancels(
  uid: string,
  cancel: OwedCancelSender,
  reportError: (error: unknown) => void,
): Promise<readonly string[]> {
  // A launch reads what an earlier one owed first. Awaited only until it has run, so a flush in a
  // hydrated process starts its cancels at once (settleEntryDeleteCancel relies on that).
  if (storeState === 'unread') await hydrateOwedEntryDeleteCancels();
  const entryIds = owedEntryDeleteCancels(uid);
  let sent: readonly string[] = [];
  for (const entryId of entryIds) {
    const stamps = owed.get(uid)?.get(entryId);
    if (!stamps || isEntryDeleteInFlight(uid, entryId)) continue;
    forgetOwedEntryDeleteCancel(uid, entryId);
    for (const stamp of stamps) {
      try {
        await sendOne(uid, entryId, stamp, cancel);
        if (!sent.includes(entryId)) sent = [...sent, entryId];
      } catch (e) {
        // A cancel naming its own account, sent after a switch, is refused as session_mismatch: the
        // expected answer, so it is owed again for that account and not reported.
        if (!isSessionMismatch(e)) reportError(e);
        oweEntryDeleteCancel(uid, entryId, stamp);
      }
    }
  }
  return sent;
}
