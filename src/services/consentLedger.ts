/**
 * The device side of the server consent ledger (GOO-893): an outbox that sends the signed-in
 * account's cloud grant to `grant_consent` (and, GOO-969, its unsent analytics answer, through
 * analyticsLedgerOutbox.ts), and a restore that reconciles the device's grant with
 * `my_consents()` after a sign-in or a reinstall.
 *
 * The stored grant IS the outbox: a grant not yet acknowledged carries no `recorded` mark, and its
 * key is derived from it, so there is no second queue to fall out of step. Recording never waits on
 * the ledger, and uploads do not either (decision 003, GOO-893 amendment) unless the server's
 * collection_grant_gate switch is on (GOO-1020): then collectionGrant.ts waits for this outbox to
 * record the grant before anything is sent. A grant that cannot be sent stays on the device and is
 * sent on the next trigger.
 *
 * Every send and restore runs through one serial chain, so a restore never reads the ledger before
 * a send and then undoes that send's acknowledgement.
 */
import * as Sentry from '@sentry/react-native';
import { isTransportMessage } from '../utils/errors';
import { AppState } from 'react-native';
import {
  applyConsentLedgerUpdate,
  bindUnboundCloudConsent,
  loadTranscriptionPreference,
  onTranscriptionPreferenceLanded,
} from './transcriptionPreference';
import { cloudConsentFor, dropGrant, markGrantRecorded, unrecordedGrantFor } from './transcriptionPreferenceState';
import {
  CLOUD_DISCLOSURE_SHA256,
  cloudConsentClientKey,
  reconcileWithLedger,
  type LedgerFailure,
} from './consentLedgerState';
import { activeProcessingWithdrawal } from './processingWithdrawalState';
import { applyLedgerAnalyticsConsent, setAnalyticsConsentAccount } from './analyticsConsent';

function journal(): typeof import('../supabase/journal') {
  return require('../supabase/journal') as typeof import('../supabase/journal');
}

/** Required when used, like journal(): it pulls in AsyncStorage, which importers need not mock. */
function analyticsOutbox(): typeof import('./analyticsLedgerOutbox') {
  return require('./analyticsLedgerOutbox') as typeof import('./analyticsLedgerOutbox');
}

/** Failures already reported this session: a missing RPC or a release bug, once each, not per send. */
let reported: ReadonlySet<LedgerFailure | 'restore'> = new Set();

function reportOnce(kind: LedgerFailure | 'restore', error: unknown): void {
  if (reported.has(kind)) return;
  reported = new Set([...reported, kind]);
  Sentry.captureException(error, { tags: { flow: 'consentLedger', reason: kind } });
}

/**
 * The database answered that it has no ledger (an older backend). Every send and restore is
 * skipped until the account changes or the app relaunches, so a cloud take is not one more
 * doomed call each until the backend ships.
 */
let ledgerMissing = false;

function noteMissingLedger(error: unknown): void {
  ledgerMissing = true;
  reportOnce('missing_rpc', error);
}

let chain: Promise<void> = Promise.resolve();
/** A flush queued but not started yet; a second request for the same account joins it. */
let queuedFlush: { readonly uid: string; readonly promise: Promise<void> } | null = null;

function settled(): void {}

/** Jobs never reject (each catches its own failures); the chain still survives one that did. */
function serially(job: () => Promise<void>): Promise<void> {
  const run = chain.then(job);
  chain = run.then(settled, settled);
  return run;
}

async function sendGrant(uid: string): Promise<void> {
  if (ledgerMissing) return;
  const grant = unrecordedGrantFor(await loadTranscriptionPreference(), uid);
  if (!grant) return;
  try {
    const receipt = await journal().grantConsentRpc(
      {
        kind: 'collection',
        version: grant.version,
        disclosureSha256: CLOUD_DISCLOSURE_SHA256,
        channel: grant.channel ?? 'device_backfill',
        clientKey: cloudConsentClientKey(grant),
        grantedAt: new Date(grant.at).toISOString(),
      },
      uid,
    );
    // A revoked receipt is this key's own row, revoked since (a stale retry): the revoke wins.
    await applyConsentLedgerUpdate((pref) =>
      receipt.revokedAt === null ? markGrantRecorded(pref, uid, grant.at) : dropGrant(pref, uid, grant.at),
    );
  } catch (error) {
    const failure = journal().ledgerFailureOf(error);
    // A withdrawal is in force, or one newer than this grant was since reinstated: the server
    // wins, and the next cloud take asks again.
    if (failure === 'withdrawn') await applyConsentLedgerUpdate((pref) => dropGrant(pref, uid, grant.at));
    else if (failure === 'missing_rpc') noteMissingLedger(error);
    else if (failure === 'rejected') reportOnce(failure, error);
    // transient: kept, and sent on the next trigger.
  }
}

const analyticsHooks = { onMissing: noteMissingLedger, report: reportOnce };

/** `uid`'s unsent analytics answer (GOO-969), after the cloud grant. */
async function sendAnalytics(uid: string): Promise<void> {
  if (ledgerMissing) return;
  await analyticsOutbox().sendAnalyticsIntent(uid, analyticsHooks);
}

/**
 * Sends `uid`'s unacknowledged grants (cloud, then analytics), if it has any. Only for the account signed in now: another
 * account's grant waits until it signs in again. Never rejects. A no-op without the Supabase backend.
 */
export function flushConsentOutbox(uid: string | null | undefined): Promise<void> {
  if (!uid) return Promise.resolve();
  if (queuedFlush?.uid === uid) return queuedFlush.promise;
  const promise: Promise<void> = serially(async () => {
    if (queuedFlush?.promise === promise) queuedFlush = null;
    await sendGrant(uid);
    await sendAnalytics(uid);
  });
  queuedFlush = { uid, promise };
  return promise;
}

/** How long a gated send waits for the ledger to record its grant before it reads `unknown` (GOO-1020). */
export const GRANT_RECORD_DEADLINE_MS = 10_000;

/**
 * Sends `uid`'s unrecorded collection grant, for a gated send waiting on it (GOO-1020), and resolves
 * once `uid`'s grant is recorded, once that send has run, or at the deadline, whichever comes first.
 * Never sends analytics, and never waits for an analytics send: one already on the serial chain
 * cannot hold the caller past the moment the grant lands or past the deadline. The caller holds the
 * drain's single-flight worker while it waits, so the wait must end. Never rejects.
 */
export async function awaitCollectionGrantRecord(uid: string, deadlineMs = GRANT_RECORD_DEADLINE_MS): Promise<void> {
  let finish: () => void = settled;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const timer = setTimeout(finish, deadlineMs);
  const stopWatching = onTranscriptionPreferenceLanded(() => {
    void loadTranscriptionPreference().then((pref) => {
      if (cloudConsentFor(pref, uid)?.recorded === true) finish();
    });
  });
  void serially(() => sendGrant(uid)).then(finish);
  await done;
  clearTimeout(timer);
  stopWatching();
}

async function restore(uid: string): Promise<void> {
  if (ledgerMissing) return;
  try {
    // A grant no account holds yet goes to this one first (GOO-654). RecordingProvider starts the
    // same bind without awaiting it; reconciling before it lands would miss a server revoke of the
    // grant the bind is about to assign, and the outbox would then send it. Idempotent.
    await bindUnboundCloudConsent(uid);
    // GOO-969: an analytics grant given with no account is this one's, and a revoke not yet
    // recorded keeps capture stopped whatever the ledger is about to say.
    await analyticsOutbox().restoreAnalyticsIntent(uid);
    const { myConsents, activeProcessingWithdrawals, loadAnalyticsRevokeMarker } = journal();
    // GOO-1015: the analytics off marker, read with the rows, so a grant made now can tell the
    // server which revokes it saw. Unreadable is unknown, not "none": the grant then claims nothing.
    const [rows, withdrawals, revokeMarker] = await Promise.all([
      myConsents(uid),
      activeProcessingWithdrawals(uid),
      loadAnalyticsRevokeMarker(uid).catch((): undefined => undefined),
    ]);
    const withdrawn = activeProcessingWithdrawal(withdrawals, 'collection') !== null;
    // Analytics stops for a withdrawal of either scope (decision 034).
    applyLedgerAnalyticsConsent(uid, {
      rows,
      processingWithdrawn: withdrawals.some((row) => row.reinstatedAt === null),
      ...(revokeMarker === undefined ? {} : { revokeMarker }),
    });
    await applyConsentLedgerUpdate((pref) => reconcileWithLedger(pref, uid, rows, withdrawn));
  } catch (error) {
    // Analytics fails closed: an unreadable ledger is no consent (decision 034).
    applyLedgerAnalyticsConsent(uid, null);
    // No ledger (an older database), or no answer: the device keeps what it holds, as before.
    if (journal().ledgerFailureOf(error) === 'missing_rpc') noteMissingLedger(error);
    // A dropped connection is the network, not a bug: the next foreground retries (GOO-968).
    else if (!isTransportMessage(error)) reportOnce('restore', error);
  }
}

/**
 * Reconciles `uid`'s grant with the ledger, then sends whatever is still unacknowledged. Run on
 * every account change (RecordingProvider) and on every return to the foreground, so a reinstall
 * or a sign-in on a new device restores a live grant for the current disclosure, and a grant
 * revoked elsewhere (a withdrawal on another device, reinstated or not) stops counting here
 * without waiting for a relaunch.
 */
export function syncConsentLedger(uid: string | null | undefined): Promise<void> {
  // Before anything is read: a different account, or none, has no analytics consent until its
  // own ledger says so.
  setAnalyticsConsentAccount(uid || null);
  if (!uid) {
    // Signed out: the foreground watch must not pick the departed account back up.
    watchedUid = null;
    return Promise.resolve();
  }
  // A new account is a fresh look: the backend may have shipped the ledger since.
  if (uid !== watchedUid) ledgerMissing = false;
  watchGrants(uid);
  return serially(() => restore(uid)).then(() => flushConsentOutbox(uid));
}

/** The account the outbox sends for when a grant lands; the latest one synced. */
let watchedUid: string | null = null;
let unwatch: (() => void) | null = null;

function watchGrants(uid: string): void {
  watchedUid = uid;
  if (unwatch) return;
  const stopGrants = onTranscriptionPreferenceLanded(() => {
    void flushConsentOutbox(watchedUid);
  });
  const foreground = AppState.addEventListener('change', (state) => {
    if (state === 'active') void syncConsentLedger(watchedUid);
  });
  unwatch = () => {
    stopGrants();
    foreground.remove();
  };
}

/** Test seam: forget the session's reports, the watcher and any queued work. */
export function resetConsentLedgerForTests(): void {
  reported = new Set();
  ledgerMissing = false;
  chain = Promise.resolve();
  queuedFlush = null;
  unwatch?.();
  unwatch = null;
  watchedUid = null;
}
