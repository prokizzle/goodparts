/**
 * The analytics half of the consent ledger's outbox (GOO-969). consentLedger.ts runs both steps on
 * its serial chain: `restoreAnalyticsIntent` while it restores an account, `sendAnalyticsIntent`
 * when it flushes. Neither rejects.
 *
 * A grant is sent to `grant_consent` (kind `analytics`, the signed disclosure's hash); its receipt
 * opens the gate at once. A revoke is sent to `revoke_analytics_consent` under its own client key,
 * after any unrecorded own revoke it replaced (sendOwnRevokesFirst); capture stopped the
 * moment it was made (setAnalyticsRevokePending) and stays stopped until the ledger records it,
 * across relaunches. Failures follow the cloud grant's rules (consentLedgerState.LedgerFailure).
 *
 * A grant of an analytics text other than the one this build shows is never sent (GOO-1102): the
 * restore drops it and the send skips it (withoutOutdatedAnalyticsGrants), so a grant made under a
 * retired text is not resent forever while the toggle reads On.
 */
import * as Sentry from '@sentry/react-native';
import { ANALYTICS_DISCLOSURE_SHA256, type LedgerFailure } from './consentLedgerState';
import { ANALYTICS_CONSENT_VERSION } from './analyticsDisclosure';
import { ledgerMs } from './analyticsConsentState';
import {
  analyticsClientKey,
  analyticsIntentFor,
  analyticsRevokeClientKey,
  bindUnboundAnalyticsGrant,
  ownRevokesBefore,
  withoutOutdatedAnalyticsGrants,
  withOwnRevokeRecorded,
  withoutAnalyticsIntent,
  type AnalyticsIntent,
  type AnalyticsIntents,
  type AnalyticsRevoke,
  type OwnRevokeAnswer,
} from './analyticsIntentState';
import type { AnalyticsRevokeReceipt } from '../supabase/journalConsents';
import { loadAnalyticsIntents, readAnalyticsIntents, updateAnalyticsIntents } from './analyticsIntentStore';
import {
  analyticsRevokePendingGeneration,
  analyticsRevokeUnseen,
  noteAnalyticsGrantRecorded,
  noteAnalyticsRevoked,
  setAnalyticsRevokePending,
} from './analyticsConsent';

function journal(): typeof import('../supabase/journal') {
  return require('../supabase/journal') as typeof import('../supabase/journal');
}

/** How a failed send is told to the ledger's outbox, which reports and remembers once a session. */
export interface AnalyticsOutboxHooks {
  readonly onMissing: (error: unknown) => void;
  readonly report: (failure: LedgerFailure, error: unknown) => void;
}

async function clear(uid: string, intent: AnalyticsIntent): Promise<void> {
  try {
    await updateAnalyticsIntents((state) => withoutAnalyticsIntent(state, uid, intent.at, intent.kind));
  } catch (error) {
    // Kept on the device: the next sync resends it, and the ledger answers with the same row.
    Sentry.captureException(error, { tags: { flow: 'analyticsConsent', step: 'clear' } });
  }
}

function ownRevokeAnswer(receipt: AnalyticsRevokeReceipt | null): OwnRevokeAnswer | null {
  if (!receipt) return null;
  const previousMs = receipt.previousAt === null ? null : (ledgerMs(receipt.previousAt) ?? Number.NaN);
  return { atMs: ledgerMs(receipt.at), previousMs, stampedIds: receipt.stampedIds };
}

/**
 * This device's revoke `sent` is recorded (GOO-969): the outbox forgets it, keeps the server's
 * instant, and a grant waiting behind it is ordered after it (withOwnRevokeRecorded).
 */
async function recordOwnRevoke(uid: string, sent: AnalyticsRevoke, receipt: AnalyticsRevokeReceipt | null) {
  try {
    await updateAnalyticsIntents((state) => withOwnRevokeRecorded(state, uid, sent, ownRevokeAnswer(receipt)));
  } catch (error) {
    // Kept on the device: the next sync resends it, and the ledger answers the same way.
    Sentry.captureException(error, { tags: { flow: 'analyticsConsent', step: 'clear' } });
  }
}

/** Sends `intent`. A revoke is settled here, a grant by the caller. Rejects as the RPC does. */
async function send(uid: string, intent: AnalyticsIntent): Promise<void> {
  if (intent.kind === 'grant') {
    const receipt = await journal().grantConsentRpc(
      {
        kind: 'analytics',
        version: intent.version,
        disclosureSha256: ANALYTICS_DISCLOSURE_SHA256,
        channel: intent.channel,
        clientKey: analyticsClientKey(intent),
        grantedAt: new Date(intent.at).toISOString(),
        // GOO-1015: what its maker had seen of revokes; the server refuses it past a newer one.
        ...(intent.seenRevokeAt === undefined ? {} : { seenRevokedAt: new Date(intent.seenRevokeAt).toISOString() }),
      },
      uid,
    );
    noteAnalyticsGrantRecorded(uid, receipt);
    return;
  }
  const receipt = await journal().revokeAnalyticsConsentRpc(uid, analyticsRevokeClientKey(intent));
  noteAnalyticsRevoked(uid, receipt?.at ?? new Date().toISOString(), { serverInstant: receipt !== null });
  await recordOwnRevoke(uid, intent, receipt);
}

/** Tells the outbox's hooks why a send failed, and returns that failure. */
function noteFailure(error: unknown, hooks: AnalyticsOutboxHooks): LedgerFailure {
  const failure = journal().ledgerFailureOf(error);
  if (failure === 'missing_rpc') hooks.onMissing(error);
  else if (failure === 'rejected' || failure === 'superseded') hooks.report(failure, error);
  return failure;
}

/**
 * `uid`'s answer replaced this device's own revokes before the ledger recorded them (GOO-969).
 * Each goes first, oldest first, under its own client key, so the server says what each did and the
 * answer is ordered after them by those answers alone. Resolves with the answer to send now, or
 * null to keep everything for the next sync.
 */
async function sendOwnRevokesFirst(uid: string, hooks: AnalyticsOutboxHooks): Promise<AnalyticsIntent | null> {
  // Ends: each pass removes the head, or stops when its recording could not be stored.
  let previous: number | undefined;
  for (;;) {
    const next = analyticsIntentFor(await loadAnalyticsIntents(), uid);
    const head = ownRevokesBefore(next)[0];
    if (head === undefined) return next;
    // Its recording could not be stored: the next sync resends it, and the ledger replays it.
    if (head === previous) return null;
    previous = head;
    const revoke: AnalyticsRevoke = { kind: 'revoke', at: head };
    try {
      await send(uid, revoke);
    } catch (error) {
      // A withdrawal in force left nothing for the revoke to stop: settled, crediting nothing.
      if (noteFailure(error, hooks) !== 'withdrawn') return null;
      await recordOwnRevoke(uid, revoke, null);
    }
  }
}

/**
 * The ledger already holds a revoke newer than this grant (`analytics_grant_superseded`): the
 * revoke wins. The grant is dropped, never resent, and the gate reads the account as revoked.
 */
async function settleSuperseded(uid: string, grant: AnalyticsIntent): Promise<void> {
  await clear(uid, grant);
  noteAnalyticsRevoked(uid, new Date().toISOString(), { serverInstant: false });
}

/**
 * Drops grants of an earlier text (withoutOutdatedAnalyticsGrants). Resolves whether that could be
 * stored; never rejects.
 */
async function dropOutdatedGrants(): Promise<boolean> {
  try {
    await updateAnalyticsIntents((state) => withoutOutdatedAnalyticsGrants(state, ANALYTICS_CONSENT_VERSION));
    return true;
  } catch (error) {
    Sentry.captureException(error, { tags: { flow: 'analyticsConsent', step: 'clear' } });
    return false;
  }
}

/** Sends `uid`'s unsent analytics answer, if it has one. Never rejects. */
export async function sendAnalyticsIntent(uid: string, hooks: AnalyticsOutboxHooks): Promise<void> {
  const loaded = analyticsIntentFor(await loadAnalyticsIntents(), uid);
  // Never sent under this build's hash: it is dropped, and whatever it waited behind goes instead.
  const outdated = loaded?.kind === 'grant' && loaded.version !== ANALYTICS_CONSENT_VERSION;
  if (outdated && !(await dropOutdatedGrants())) return;
  const stored = outdated ? analyticsIntentFor(await loadAnalyticsIntents(), uid) : loaded;
  const intent = ownRevokesBefore(stored).length > 0 ? await sendOwnRevokesFirst(uid, hooks) : stored;
  if (!intent) return;
  // A revoke made where this grant's maker had not seen it came after the grant: the revoke wins,
  // without trusting either clock. Expected, not a failure: nothing to report.
  if (intent.kind === 'grant' && analyticsRevokeUnseen(uid, intent.seenRevokes ?? [])) {
    await clear(uid, intent);
    return;
  }
  try {
    await send(uid, intent);
  } catch (error) {
    const failure = noteFailure(error, hooks);
    if (failure === 'superseded') {
      await settleSuperseded(uid, intent);
      return;
    }
    // A withdrawal is in force: a grant is refused, and there is nothing left for a revoke to
    // stop. Either way the answer is settled. Anything else is kept for the next sync.
    if (failure !== 'withdrawn') return;
  }
  await clear(uid, intent);
  if (intent.kind === 'revoke') setAnalyticsRevokePending(uid, false);
}

/**
 * Before the gate reads `uid`'s ledger: a grant given with no account goes to this one, and a
 * revoke not yet recorded keeps capture stopped. Never rejects.
 */
export async function restoreAnalyticsIntent(uid: string): Promise<void> {
  // A toggle made while the bind waits on storage is newer than what the bind reads: it wins.
  const since = analyticsRevokePendingGeneration(uid);
  let state: AnalyticsIntents;
  try {
    // Outdated grants go first: bound first, the account's old grant would count as its answer and
    // drop a newer unbound grant of this text, and then be dropped itself, losing the Allow.
    state = await updateAnalyticsIntents((current) =>
      bindUnboundAnalyticsGrant(withoutOutdatedAnalyticsGrants(current, ANALYTICS_CONSENT_VERSION), uid),
    );
  } catch {
    // The bind waits for the next sync; what is stored still decides the gate. A store that
    // cannot be read may hold a revoke: capture stays stopped until a sync can read it.
    try {
      state = await readAnalyticsIntents();
    } catch {
      setAnalyticsRevokePending(uid, true, since);
      return;
    }
  }
  // What a store that could not be written still holds counts as the drop would leave it.
  const settled = withoutOutdatedAnalyticsGrants(state, ANALYTICS_CONSENT_VERSION);
  setAnalyticsRevokePending(uid, analyticsIntentFor(settled, uid)?.kind === 'revoke', since);
}
