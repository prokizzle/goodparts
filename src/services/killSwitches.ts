/**
 * The kill switches this device last read from the server (GOO-1019), and the synchronous
 * answer the gates ask: is this feature on?
 *
 * App-wide, not per account: the server's switches belong to the app, so one copy is kept,
 * under {@link KILL_SWITCH_CACHE_KEY}, and outlives a restart and an account change.
 *
 * The fail-safe rules (Nick, 2026-10-10):
 * - The app keeps the last switches it read. A failed read never changes them.
 * - With nothing read yet: paywall on, recording on, cloud voice OFF. Cloud voice is the safety
 *   switch, so it waits for a read before any audio leaves the phone. The vault switches are on:
 *   the vault is the journal's only path (GOO-1034 PR4), so off would show a fresh install an
 *   unavailable journal until its first read.
 * - A key the server's answer leaves out is on, as the server's own missing-row rule reads it.
 * - A server without the RPC has no switches: all on.
 *
 * Storage failures leave a breadcrumb and never throw. Device storage is not trusted: a stored
 * copy this build cannot read is ignored. AsyncStorage is required lazily, inside those guards:
 * the drain's gate imports this module, and a storage module that fails to load must cost the
 * stored copy, never the queue.
 */
import * as Sentry from '@sentry/react-native';
import {
  KILL_SWITCH_KEYS,
  type KillSwitchKey,
  type KillSwitchRead,
  type KillSwitchRows,
} from '../supabase/killSwitchRpc';

export type { KillSwitchKey } from '../supabase/killSwitchRpc';

export type KillSwitches = Readonly<Record<KillSwitchKey, boolean>>;

export const KILL_SWITCH_CACHE_KEY = 'goodparts:kill-switches';

/** What the gates use before this device has read any switch. */
export const FAIL_SAFE_KILL_SWITCHES: KillSwitches = Object.freeze({
  paywall: true,
  recording: true,
  cloud_voice: false,
  vault_reads: true,
  vault_writes: true,
  collection_grant_gate: false,
});

/**
 * What a key the server left out means: the feature switches are on unless switched off, as the
 * server itself reads a missing row. The vault switches are on too: since GOO-1034 PR4 they no
 * longer choose between the vault and PostgREST, they only take the journal offline, so a missing
 * row must not. The collection-grant gate (GOO-1020) is off unless switched on: a server without
 * its row predates the gate.
 */
const WHEN_ABSENT: KillSwitches = Object.freeze({
  paywall: true,
  recording: true,
  cloud_voice: true,
  vault_reads: true,
  vault_writes: true,
  collection_grant_gate: false,
});

/** The switches a server answer means: every key it left out reads as WHEN_ABSENT says. */
export function switchesFromRows(rows: KillSwitchRows): KillSwitches {
  return { ...WHEN_ABSENT, ...rows };
}

/** The switches after a read: null when the read changes nothing (it failed). */
export function switchesAfterRead(read: KillSwitchRead): KillSwitches | null {
  if (read.kind === 'read') return switchesFromRows(read.rows);
  if (read.kind === 'unavailable') return WHEN_ABSENT;
  return null;
}

function sameSwitches(a: KillSwitches, b: KillSwitches): boolean {
  return KILL_SWITCH_KEYS.every((key) => a[key] === b[key]);
}

/** The stored copy when well formed, else null. */
export function parseStoredKillSwitches(raw: string | null): KillSwitches | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  // A copy an older build kept lacks the keys added after it; each reads as a server answer without
  // it does (WHEN_ABSENT). The first three keys are in every copy ever written.
  const wellFormed = (key: KillSwitchKey) =>
    typeof record[key] === 'boolean' || (record[key] === undefined && LATER_KEYS.has(key));
  if (!KILL_SWITCH_KEYS.every(wellFormed)) return null;
  return Object.fromEntries(
    KILL_SWITCH_KEYS.map((key) => [key, typeof record[key] === 'boolean' ? record[key] : WHEN_ABSENT[key]]),
  ) as unknown as KillSwitches;
}

/** The keys a stored copy may lack: added after the first copy was written (GOO-1034, GOO-1020). */
const LATER_KEYS: ReadonlySet<KillSwitchKey> = new Set(['vault_reads', 'vault_writes', 'collection_grant_gate']);

export type KillSwitchListener = (next: KillSwitches, previous: KillSwitches) => void;

// The module's state. `known` is null until something was read: the server, or the stored copy.
let known: KillSwitches | null = null;
let listeners: ReadonlySet<KillSwitchListener> = new Set();
let hydration: Promise<void> | null = null;
// Device-copy writes run one after another, in the order the switches changed: an unordered pair
// could leave an older copy on disk for the next launch. write() never rejects, so one failed
// write cannot stall the chain.
let saving: Promise<void> = Promise.resolve();
// The newest server read begun, from any caller: an older answer that lands after it is dropped.
let readsBegun = 0;

/** The switches the gates use now. */
export function currentKillSwitches(): KillSwitches {
  return known ?? FAIL_SAFE_KILL_SWITCHES;
}

/** Whether a feature is on, for the gates. Synchronous: the gates cannot wait on the network. */
export function isFeatureOn(key: KillSwitchKey): boolean {
  return currentKillSwitches()[key];
}

/** Called with the new and previous switches whenever they change. Returns the unsubscribe. */
export function subscribeKillSwitches(listener: KillSwitchListener): () => void {
  listeners = new Set([...listeners, listener]);
  return () => {
    listeners = new Set([...listeners].filter((l) => l !== listener));
  };
}

function storage(): typeof import('@react-native-async-storage/async-storage').default {
  return (require('@react-native-async-storage/async-storage') as typeof import('@react-native-async-storage/async-storage')).default;
}

function noteStorageFailure(action: 'read' | 'save', error: unknown): void {
  Sentry.addBreadcrumb({
    category: 'kill-switches',
    message: `stored kill switches: ${action} failed`,
    level: 'warning',
    data: { error: error instanceof Error ? error.message : String(error) },
  });
}

async function write(switches: KillSwitches): Promise<void> {
  try {
    await storage().setItem(KILL_SWITCH_CACHE_KEY, JSON.stringify(switches));
  } catch (error) {
    noteStorageFailure('save', error);
  }
}

function save(switches: KillSwitches): void {
  saving = saving.then(() => write(switches));
}

function notify(next: KillSwitches, previous: KillSwitches): void {
  for (const listener of listeners) {
    try {
      listener(next, previous);
    } catch (error) {
      Sentry.captureException(error, { tags: { flow: 'killSwitchListener' } });
    }
  }
}

/** Adopt `next`, telling the listeners when the effective switches change. */
function adopt(next: KillSwitches, persist: boolean): void {
  const previous = currentKillSwitches();
  const unchanged = known !== null && sameSwitches(known, next);
  known = next;
  if (unchanged) return;
  if (persist) save(next);
  if (!sameSwitches(previous, next)) notify(next, previous);
}

/**
 * Loads the stored copy, once per process; every call returns the same promise. A copy is only
 * adopted while nothing newer has been read: a server read that lands first wins.
 */
export function hydrateKillSwitches(): Promise<void> {
  hydration ??= (async () => {
    let stored: KillSwitches | null = null;
    try {
      stored = parseStoredKillSwitches(await storage().getItem(KILL_SWITCH_CACHE_KEY));
    } catch (error) {
      noteStorageFailure('read', error);
    }
    if (stored && known === null) adopt(stored, false);
  })();
  return hydration;
}

/** Applies a server read. A failed read keeps the last switches. */
export function applyKillSwitchRead(read: KillSwitchRead): void {
  const next = switchesAfterRead(read);
  if (next) adopt(next, true);
}

/**
 * Claims the newest server read and returns its applier, which applies the answer only while no
 * newer read has begun. Every reader (the app's foreground reads, the drain's recheck) shares it.
 */
export function beginKillSwitchRead(): (read: KillSwitchRead) => void {
  const attempt = ++readsBegun;
  return (read) => {
    if (attempt === readsBegun) applyKillSwitchRead(read);
  };
}

/**
 * The `transcribe` function answered `cloud_voice_paused` (GOO-1019): the server's switch is off,
 * whatever this device read last. Recorded as if read, so the next takes wait without a request.
 */
export function recordCloudVoicePaused(): void {
  adopt({ ...currentKillSwitches(), cloud_voice: false }, true);
}

/** Back to a fresh process. Tests only. */
export function resetKillSwitchesForTests(): void {
  known = null;
  listeners = new Set();
  hydration = null;
  saving = Promise.resolve();
  readsBegun = 0;
}
