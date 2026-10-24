import * as Sentry from '@sentry/react-native';
import { withoutPostgrestDetail } from '../utils/errors';
import { isFeatureOn } from './killSwitches';
import { activeProcessingWithdrawal } from './processingWithdrawalState';
import { cloudConsentFor, dropGrant, takeHasCloudConsent, type TranscriptionPreference } from './transcriptionPreferenceState';

/**
 * Whether an account may send journal text, audio or derived content to our servers (GOO-918):
 * - `granted`: it holds a device grant for the CURRENT collection disclosure (or, for one take a
 *   proven merge re-owned, the merged-from anonymous account does, unless the server's
 *   collection_grant_gate switch is on) and no 'collection' withdrawal is in force;
 * - `missing`: no such grant, or a withdrawal is in force. Only the person can change that;
 * - `unknown`: the withdrawal authority could not be read, or (GOO-1020, while the server's
 *   collection_grant_gate switch is on) the server has not acknowledged the grant yet. Fails
 *   closed: nothing is sent, and the caller asks again later rather than asking the person.
 */
export type CollectionGrantStatus = 'granted' | 'missing' | 'unknown';

export interface CollectionGrantOptions {
  /**
   * The anonymous account a proven merge moved this take from (GOO-526). Its grant covers the take
   * while the server's collection_grant_gate switch is off; see {@link consentMergedFrom}.
   */
  readonly mergedFrom?: string | null;
}

/**
 * The merged-from account whose grant may cover a take, or undefined when only the take's owner's
 * own grant counts.
 *
 * GOO-1020 (Nick, option b): while the server's collection_grant_gate switch is on, it admits
 * journal text only on the account's own live grant, never on one carried in by a merge. So a take
 * a merge re-owned is `missing` until the destination gives its own grant: the drain parks it for
 * the person, and the destination is asked. The anonymous grant is never copied across. With the
 * switch off, as seeded, the merged-from grant covers the take as before.
 */
function consentMergedFrom(mergedFrom: string | null | undefined): string | undefined {
  if (!mergedFrom || isFeatureOn('collection_grant_gate')) return undefined;
  return mergedFrom;
}

/**
 * The one definition of the collection grant. Every gate (the transcription drain, the store's
 * submits and edits, Visits, Ask and the onboarding seed) asks this. Never rejects.
 *
 * Reads storage rather than the synchronous cache, because a gate can run on relaunch before the
 * startup hydration has landed, and an unhydrated cache reads as "no grant". Loaded lazily: the
 * storage module pulls in AsyncStorage, which the store and the Supabase helpers must not.
 */
export async function collectionGrantStatus(
  uid: string | null,
  options: CollectionGrantOptions = {},
): Promise<CollectionGrantStatus> {
  const consented = takeHasCloudConsent(await loadPreference(), {
    uid,
    mergedFrom: consentMergedFrom(options.mergedFrom),
  });
  if (!consented) return 'missing';
  try {
    const { activeProcessingWithdrawals } = require('../supabase/journal') as typeof import('../supabase/journal');
    const withdrawals = await activeProcessingWithdrawals(uid);
    if (activeProcessingWithdrawal(withdrawals, 'collection') !== null) return 'missing';
  } catch (error) {
    Sentry.captureException(error, { tags: { flow: 'cloudConsentWithdrawalCheck' } });
    return 'unknown';
  }
  return (await grantAcknowledged(uid)) ? 'granted' : 'unknown';
}

function loadPreference(): Promise<TranscriptionPreference> {
  const { loadTranscriptionPreference } = require('./transcriptionPreference') as typeof import('./transcriptionPreference');
  return loadTranscriptionPreference();
}

/** Whether the server ledger has acknowledged `uid`'s own grant: with the switch on, the only grant that admits a send. */
function ownGrantRecorded(pref: TranscriptionPreference, uid: string | null): boolean {
  return cloudConsentFor(pref, uid)?.recorded === true;
}

/**
 * GOO-1020 (Nick, 2026-10-09): while the server's collection_grant_gate switch is on, it refuses
 * journal text from an account whose grant it has not recorded, so a send waits for the
 * acknowledgement. An unacknowledged grant is sent to the consent ledger now and read again once
 * that send has run, or after a bounded wait (the drain holds its single-flight worker meanwhile);
 * still unacknowledged (offline, slow, or the ledger refused it) is `unknown`, which every caller
 * keeps and retries. With the switch off, as seeded, nothing waits: the ledger stays the outbox it
 * was (decision 003), and a ledger that refuses a grant cannot hold an upload back.
 */
async function grantAcknowledged(uid: string | null): Promise<boolean> {
  if (!isFeatureOn('collection_grant_gate')) return true;
  if (ownGrantRecorded(await loadPreference(), uid)) return true;
  const { awaitCollectionGrantRecord } = require('./consentLedger') as typeof import('./consentLedger');
  // A uid, here: with the switch on only the owner's own grant counts, and a null owner holds none.
  await awaitCollectionGrantRecord(uid as string);
  return ownGrantRecorded(await loadPreference(), uid);
}

const REFUSAL_MESSAGE: Readonly<Record<Exclude<CollectionGrantStatus, 'granted'>, string>> = {
  missing: 'Turn on “Store and analyse your journal in the cloud” to save this. Nothing was sent.',
  unknown: 'We couldn’t check your privacy settings, so nothing was sent. Try again when you’re online.',
};

/**
 * A send refused before any network call because the collection grant is missing or unknown. Its
 * message is what a screen shows when it has nothing better to say; the inline note beside the
 * action offers the switch.
 */
export class CollectionGrantRequiredError extends Error {
  /** Why nothing was sent. The pinned name (contract v2); `reason` is the same value. */
  readonly status: Exclude<CollectionGrantStatus, 'granted'>;

  constructor(status: Exclude<CollectionGrantStatus, 'granted'>) {
    super(REFUSAL_MESSAGE[status]);
    this.name = 'CollectionGrantRequiredError';
    this.status = status;
  }

  get reason(): Exclude<CollectionGrantStatus, 'granted'> {
    return this.status;
  }
}

export function isCollectionGrantRequired(error: unknown): error is CollectionGrantRequiredError {
  return error instanceof CollectionGrantRequiredError;
}

/** The pinned name of the guard (contract v2); the same function as isCollectionGrantRequired. */
export const isCollectionGrantRequiredError = isCollectionGrantRequired;

/**
 * The SERVER refusing a send for want of a recorded grant (GOO-1020), as an `unknown` refusal. Its
 * own class so the drain can count repeats: the device reads its grant as fine, so a take the
 * server keeps refusing would otherwise be deferred and retried forever.
 */
export class ServerGrantRefusalError extends CollectionGrantRequiredError {
  constructor() {
    super('unknown');
    this.name = 'ServerGrantRefusalError';
  }
}

/**
 * The server's own collection-grant refusal (GOO-1020): the admit RPCs raise it, and the edge
 * functions answer it, when the collection_grant_gate switch is on and the account's grant has not
 * reached the server's consent ledger.
 */
export const SERVER_COLLECTION_GRANT_MISSING = 'collection_grant_missing';

/**
 * The server refusing for want of a recorded grant, read as this module's `unknown`: the device
 * holds a grant the server has not recorded yet (or the take's only grant was carried from a merged
 * account), so the send waits and is tried again, as when the grant cannot be checked. Null for
 * any other error. Matches the whole server message (`collection_grant_missing [code=P0001]`), never
 * a substring, so another error that merely mentions the code is not taken for it.
 */
export function asServerGrantRefusal(error: unknown): ServerGrantRefusalError | null {
  if (error instanceof CollectionGrantRequiredError || !(error instanceof Error)) return null;
  return withoutPostgrestDetail(error.message) === SERVER_COLLECTION_GRANT_MISSING
    ? new ServerGrantRefusalError()
    : null;
}

type RefusalListener = (status: CollectionGrantRequiredError['status']) => void;
// Replaced rather than mutated, so a listener that unsubscribes during the loop cannot skip another.
let refusalListeners: ReadonlyArray<RefusalListener> = [];

/**
 * Calls `listener` whenever a backstop refuses a send, so an inline note on screen can show the
 * current answer even when the refusal came from a path the screen did not check first. Returns the
 * unsubscribe.
 */
export function onCollectionGrantRefused(listener: RefusalListener): () => void {
  refusalListeners = [...refusalListeners, listener];
  return () => {
    refusalListeners = refusalListeners.filter((registered) => registered !== listener);
  };
}

/**
 * GOO-1020: the server kept refusing `uid`'s sends for want of a live grant although the device
 * holds `uid`'s own grant marked recorded, so that mark is stale (the row was revoked or its
 * disclosure retired since the device last read the ledger). The device drops that grant, exactly
 * as the ledger's own reconcile drops a recorded grant the server no longer holds
 * (consentLedgerState). `uid` then reads as `missing`, the pending card offers the collection
 * switch, and a fresh grant is sent as a new ledger row.
 *
 * Device only: no server row is touched, so the disclosure history keeps every row it had. Only
 * the grant stamped when this ran is dropped, so one given meanwhile stays; an unrecorded grant is
 * left to the outbox, which is still trying to record it. Never rejects.
 */
export async function dropServerRejectedGrant(uid: string | null | undefined): Promise<void> {
  if (!uid) return;
  // Neither call rejects: the read falls back to the default preference, and the update reports a
  // failed write by resolving false.
  const grant = cloudConsentFor(await loadPreference(), uid);
  if (!grant?.recorded) return;
  const { applyConsentLedgerUpdate } = require('./transcriptionPreference') as typeof import('./transcriptionPreference');
  await applyConsentLedgerUpdate((pref) => dropGrant(pref, uid, grant.at));
}

function announceRefusal(status: CollectionGrantRequiredError['status']): void {
  for (const listener of refusalListeners) {
    try {
      listener(status);
    } catch (error) {
      Sentry.captureException(error, { tags: { flow: 'collectionGrantRefused' } });
    }
  }
}

/** Resolves when `uid` may send; otherwise throws a CollectionGrantRequiredError. No network call is made for a missing grant. */
export async function requireCollectionGrant(uid: string | null, options: CollectionGrantOptions = {}): Promise<void> {
  const status = await collectionGrantStatus(uid, options);
  if (status === 'granted') return;
  announceRefusal(status);
  throw new CollectionGrantRequiredError(status);
}

/**
 * `error` as the server's `unknown` refusal (a ServerGrantRefusalError) when it is the server's
 * collection-grant refusal, announced to the inline notes as {@link requireCollectionGrant}'s own
 * refusal is; any other error unchanged. For the sends the server gates (GOO-1020 B2): their callers
 * already keep the work and offer a retry for an `unknown` refusal, so a send the server refused
 * waits the same way.
 */
export function serverGrantRefusalOr(error: unknown): unknown {
  const refusal = asServerGrantRefusal(error);
  if (refusal === null) return error;
  announceRefusal(refusal.status);
  return refusal;
}
