/**
 * Settings' "Disconnect ChatGPT" (GOO-901): revoke every OAuth grant on the account through
 * Supabase Auth, then record the revoke in the consent ledger.
 *
 * ORDER. Auth first, the ledger second: the reverse could leave a record saying "revoked" while
 * the connector can still read. When the ledger call fails, access is already stopped; a note is
 * kept on the device and the next load of the card sends the call again (the outbox pattern of
 * consentLedger.ts). The call carries no time: the server reads its cutoff from Auth's own revoke
 * times and stamps nothing while a grant is live, so a device clock that is off, or a reconnect
 * before the retry, cannot leave the wrong row live or close a live one.
 *
 * A record the server refuses for good is reported once and dropped; a backend without the RPC yet
 * (a bundle ahead of its migration) keeps it quietly (pendingLedgerAction).
 *
 * ONE ACCOUNT. Auth's grant endpoints act for whatever session is current and cannot carry the
 * expected-caller header, so the session's uid is checked against the account the screen showed
 * before the list and before each revoke.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  accountChangedError,
  parsePendingRevokes,
  pendingLedgerAction,
  pendingRevokeFor,
  serializePendingRevokes,
  withPendingRevoke,
  withoutPendingRevoke,
  type ChatGptGrant,
  type DisconnectOutcome,
  type PendingRevokes,
} from './chatgptConnectionState';

const PENDING_KEY = 'goodparts:chatgptDisconnectPending';

function grants(): typeof import('../supabase/oauthGrants') {
  return require('../supabase/oauthGrants') as typeof import('../supabase/oauthGrants');
}

function journal(): typeof import('../supabase/journal') {
  return require('../supabase/journal') as typeof import('../supabase/journal');
}

function report(step: 'revoke' | 'ledger' | 'pending', error: unknown): void {
  Sentry.captureException(error, { tags: { flow: 'chatgptDisconnect', step } });
}

/** A grant failure that needs no report: no network, or a session Auth no longer holds. */
function isExpectedGrantFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const failure = (error as { grantFailure?: unknown }).grantFailure;
  return failure === 'transient' || failure === 'session';
}

/** Applies {@link pendingLedgerAction}; resolves whether the record is kept for another try. */
async function settleLedgerFailure(uid: string, sentAt: string, error: unknown): Promise<boolean> {
  const action = pendingLedgerAction(journal().ledgerFailureOf(error));
  if (action.report) report('ledger', error);
  if (!action.keep) await clearPending(uid, sentAt);
  return action.keep;
}

/** A disconnect that revoked grants and closed no ledger row: worth seeing, not an error to the person. */
function warnIfNothingStamped(stamped: number, revoked: number): void {
  if (stamped > 0 || revoked === 0) return;
  Sentry.captureMessage('chatgpt_disconnect_ledger_stamped_nothing', {
    level: 'warning',
    tags: { flow: 'chatgptDisconnect', step: 'ledger' },
    extra: { revoked },
  });
}

async function loadPending(): Promise<PendingRevokes> {
  try {
    return parsePendingRevokes(await AsyncStorage.getItem(PENDING_KEY));
  } catch {
    return {};
  }
}

let pendingChain: Promise<void> = Promise.resolve();

/** Read-modify-write of the pending record, one at a time. Rejects only when storage does. */
function updatePending(change: (pending: PendingRevokes) => PendingRevokes): Promise<void> {
  const run = pendingChain.then(async () => {
    await AsyncStorage.setItem(PENDING_KEY, serializePendingRevokes(change(await loadPending())));
  });
  pendingChain = run.catch(() => undefined);
  return run;
}

/** Clears `uid`'s pending revoke if it is still the one just sent; a later one stays. */
async function clearPending(uid: string, sentAt: string): Promise<void> {
  try {
    await updatePending((pending) => (pendingRevokeFor(pending, uid) === sentAt ? withoutPendingRevoke(pending, uid) : pending));
  } catch (error) {
    report('pending', error);
  }
}

/**
 * Sends `uid`'s pending revoke to the ledger, if it has one. Never rejects: `recorded`, `pending`
 * (kept for the next try), `dropped` (refused for good, reported) or `none`.
 */
export async function flushPendingSharingRevoke(uid: string): Promise<'recorded' | 'pending' | 'dropped' | 'none'> {
  const at = pendingRevokeFor(await loadPending(), uid);
  if (at === null) return 'none';
  try {
    await journal().revokeConnectorSharingRpc(uid);
  } catch (error) {
    return (await settleLedgerFailure(uid, at, error)) ? 'pending' : 'dropped';
  }
  await clearPending(uid, at);
  return 'recorded';
}

/** The account's active ChatGPT grants, after retrying a disconnect the ledger has not recorded. */
export async function loadChatGptGrants(uid: string): Promise<ChatGptGrant[]> {
  const api = grants();
  if ((await api.sessionUid()) !== uid) throw accountChangedError();
  await flushPendingSharingRevoke(uid);
  return api.listOAuthGrants();
}

type RevokeTally = { readonly done: number; readonly failed: number; readonly accountChanged: boolean };

async function revokeAll(expectedUid: string, list: readonly ChatGptGrant[]): Promise<RevokeTally> {
  const api = grants();
  let done = 0;
  let failed = 0;
  for (const grant of list) {
    try {
      if ((await api.sessionUid()) !== expectedUid) return { done, failed, accountChanged: true };
      await api.revokeOAuthGrant(grant.clientId);
      done += 1;
    } catch (error) {
      failed += 1;
      if (!isExpectedGrantFailure(error)) report('revoke', error);
    }
  }
  return { done, failed, accountChanged: false };
}

/** Disconnects every ChatGPT connection on `expectedUid`'s account. Never rejects. */
export async function disconnectChatGpt(expectedUid: string): Promise<DisconnectOutcome> {
  const api = grants();
  let list: ChatGptGrant[];
  try {
    if ((await api.sessionUid()) !== expectedUid) return 'account_changed';
    list = await api.listOAuthGrants();
  } catch (error) {
    if (!isExpectedGrantFailure(error)) report('revoke', error);
    return 'failed';
  }

  const tally = await revokeAll(expectedUid, list);
  if (tally.accountChanged) return tally.done > 0 ? 'partial' : 'account_changed';
  if (tally.failed > 0) return tally.done > 0 ? 'partial' : 'failed';

  // Every grant is gone. Note it before sending, so a send that never lands is retried. The time is
  // only the note's identity on this device; the server never sees it.
  const at = new Date().toISOString();
  try {
    await updatePending((pending) => withPendingRevoke(pending, expectedUid, at));
  } catch (error) {
    report('pending', error);
  }
  let stamped: number;
  try {
    stamped = await journal().revokeConnectorSharingRpc(expectedUid);
  } catch (error) {
    // Refused for good: access is stopped and the failure is reported; there is nothing to retry.
    return (await settleLedgerFailure(expectedUid, at, error)) ? 'disconnected_unrecorded' : 'disconnected';
  }
  await clearPending(expectedUid, at);
  warnIfNothingStamped(stamped, tally.done);
  return 'disconnected';
}
