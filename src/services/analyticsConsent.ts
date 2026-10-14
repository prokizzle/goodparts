/**
 * The device's analytics consent state (GOO-776, decision 034): derived from the consent ledger on
 * every account change and foreground (consentLedger.restore), applied to PostHog, and announced
 * to listeners. Starts at `none`, and goes back to `none` the moment the account changes, so one
 * account's grant never covers another while the ledger is asked again.
 *
 * The state lives in memory only. A cold start knows nothing until the ledger answers, which is
 * the point: nothing reaches PostHog on the strength of an answer the server has not just given.
 */
import disclosureRegistry from './consent-disclosures.json';
import { ANALYTICS_CONSENT_VERSION } from './analyticsDisclosure';
import {
  analyticsRevokesIn,
  deriveAnalyticsConsent,
  gatedAnalyticsVersions,
  hasCarriedAnalyticsGrant,
  hasLiveAnalyticsGrant,
  hasOutdatedAnalyticsGrant,
  hasUnseenAnalyticsRevoke,
  ledgerMs,
  registeredAnalyticsVersions,
  withAnalyticsReceipt,
  withAnalyticsRevoked,
  type AnalyticsConsentState,
  type AnalyticsRevokesSeen,
} from './analyticsConsentState';
import type { LedgerConsent } from './consentLedgerState';

export type { AnalyticsConsentState, AnalyticsRevokesSeen };

/**
 * What a sink is told with each state: the account the state belongs to, and whether it comes from
 * an unreadable ledger for that same account (`transient`: stop capturing, but keep what is
 * queued and the identity, since nothing says consent was taken back).
 */
export interface AnalyticsConsentScope {
  readonly account: string | null;
  readonly transient: boolean;
}

export type AnalyticsConsentSink = (next: AnalyticsConsentState, scope: AnalyticsConsentScope) => void;

// Strict re-consent (decision 039): only a grant of the text this build shows opens the gate.
const REGISTERED_VERSIONS = gatedAnalyticsVersions(
  registeredAnalyticsVersions(disclosureRegistry.disclosures),
  ANALYTICS_CONSENT_VERSION,
);

let state: AnalyticsConsentState = 'none';
/** The state came from an unreadable ledger, not from an answer. */
let transient = false;
let account: string | null = null;
/**
 * The last ledger answer. `revokeMarker` is the account's analytics off marker as the server sends
 * it (null: none), read with the rows (GOO-1015); absent when it was not read.
 */
type LedgerAnswer = {
  readonly rows: readonly LedgerConsent[];
  readonly processingWithdrawn: boolean;
  readonly revokeMarker?: string | null;
};
let lastLedger: LedgerAnswer | null = null;
let locallyDeclined = false;
/** The account whose revoke this device made and the ledger has not recorded yet (GOO-969). */
let revokePendingFor: string | null = null;
/** How many times each account's pending revoke was set, so a stale reader can tell it moved. */
let revokePendingGenerations: ReadonlyMap<string, number> = new Map();
let ledgerListeners: readonly (() => void)[] = [];
let listeners: readonly ((next: AnalyticsConsentState) => void)[] = [];
let sink: AnalyticsConsentSink | null = null;

export function analyticsConsentState(): AnalyticsConsentState {
  return state;
}

/**
 * Where each new state is applied before any listener hears of it: posthog.ts, which registers
 * itself when it loads (this module does not import it, so the consent ledger does not pull the
 * PostHog SDK in). Applied the current state at once.
 */
export function setAnalyticsConsentSink(apply: AnalyticsConsentSink): void {
  sink = apply;
  apply(state, { account, transient });
}

/** Called with each new state, after the sink. Returns the unsubscribe. */
export function onAnalyticsConsentChange(listener: (next: AnalyticsConsentState) => void): () => void {
  listeners = [...listeners, listener];
  return () => {
    listeners = listeners.filter((candidate) => candidate !== listener);
  };
}

/**
 * Applies `next`. The sink hears it again when only `transient` changed: a real `none` after an
 * unreadable-ledger `none` is a reset the pause did not do. Listeners hear state changes only.
 */
function commit(next: AnalyticsConsentState, nextTransient = false): void {
  const changed = next !== state;
  if (!changed && nextTransient === transient) return;
  state = next;
  transient = nextTransient;
  // PostHog first, so a listener that captures sees the client already opted in or out.
  sink?.(next, { account, transient });
  if (!changed) return;
  for (const listener of listeners) listener(next);
}

function declinedNow(): boolean {
  return locallyDeclined || (account !== null && revokePendingFor === account);
}

/** `unreadable`: the ledger was asked for this account and gave no answer. */
function recompute(unreadable = false): void {
  const declined = declinedNow();
  if (!lastLedger) {
    commit(declined ? 'declined' : 'none', unreadable && !declined);
    return;
  }
  commit(
    deriveAnalyticsConsent({
      rows: lastLedger.rows,
      registeredVersions: REGISTERED_VERSIONS,
      processingWithdrawn: lastLedger.processingWithdrawn,
      locallyDeclined: declined,
    }),
  );
}

/**
 * The account the ledger is about to be read for. A different account than before, or none,
 * drops back to `none` at once.
 */
export function setAnalyticsConsentAccount(uid: string | null): void {
  if (uid === account) return;
  account = uid;
  lastLedger = null;
  recompute();
}

/**
 * The ledger's answer for `uid`: its rows and whether any processing withdrawal is in force, or
 * null when it could not be read. An unreadable ledger is `none`, never the last answer, so a
 * withdrawal elsewhere is never missed for want of a network; it is a transient `none`, which
 * pauses capture without discarding what consent already allowed. An answer for an account the
 * device has since left is ignored.
 */
export function applyLedgerAnalyticsConsent(
  uid: string,
  ledger: LedgerAnswer | null,
): void {
  if (uid !== account) return;
  lastLedger = ledger;
  recompute(ledger === null);
  for (const listener of ledgerListeners) listener();
}

/**
 * A processing withdrawal (either scope) this device just made for `uid`: closes the gate at once,
 * without waiting for the ledger to be read again. Ignored for an account the device has left.
 */
export function noteAnalyticsProcessingWithdrawn(uid: string): void {
  if (uid !== account) return;
  lastLedger = { rows: lastLedger?.rows ?? [], processingWithdrawn: true };
  recompute();
}

/**
 * GOO-969: the person turned analytics off on this device for `uid`, and the ledger has not
 * recorded it yet (`true`), or it has, or they turned it back on (`false`). While pending, capture
 * for that account stops at once, whatever the last ledger answer said.
 *
 * `since`: the {@link analyticsRevokePendingGeneration} a caller read before it looked at storage.
 * When the flag was set for `uid` after that, this answer is older than the one in force and is
 * ignored, so a restore's stale read never undoes a toggle made while it waited.
 */
export function setAnalyticsRevokePending(uid: string, pending: boolean, since?: number): void {
  if (since !== undefined && since !== analyticsRevokePendingGeneration(uid)) return;
  revokePendingGenerations = new Map([...revokePendingGenerations, [uid, analyticsRevokePendingGeneration(uid) + 1]]);
  if (pending) revokePendingFor = uid;
  else if (revokePendingFor === uid) revokePendingFor = null;
  recompute();
}

/** The count {@link setAnalyticsRevokePending}'s `since` is checked against, for `uid`. */
export function analyticsRevokePendingGeneration(uid: string): number {
  return revokePendingGenerations.get(uid) ?? 0;
}

/**
 * `grant_consent`'s receipt for `uid`, added to the last ledger answer so the gate opens without
 * waiting for the next read. Ignored for another account, or before the ledger has answered.
 */
export function noteAnalyticsGrantRecorded(uid: string, receipt: LedgerConsent): void {
  if (uid !== account || !lastLedger) return;
  lastLedger = { ...lastLedger, rows: withAnalyticsReceipt(lastLedger.rows, receipt) };
  recompute();
}

/** `revoke_consent('analytics')` took force for `uid` at `at`: the last answer's rows follow. */
export function noteAnalyticsRevoked(uid: string, at: string, source: { readonly serverInstant: boolean } = { serverInstant: true }): void {
  if (uid !== account || !lastLedger) return;
  const { revokeMarker: marker, ...rest } = lastLedger;
  lastLedger = {
    ...rest,
    rows: withAnalyticsRevoked(lastLedger.rows, at),
    // This device's own off is the newest the server recorded (GOO-1015), while the marker is known.
    // An instant from this device's clock is not the server's: the marker becomes unknown, so the
    // next grant claims nothing seen rather than a time a fast clock put past revokes made elsewhere.
    ...(marker === undefined || !source.serverInstant ? {} : { revokeMarker: laterInstant(marker, at) }),
  };
  recompute();
}

/** The later of a known marker (or none) and `at`, as written. */
function laterInstant(marker: string | null, at: string): string {
  if (marker === null) return at;
  return (ledgerMs(at) ?? -Infinity) > (ledgerMs(marker) ?? -Infinity) ? at : marker;
}

const NO_REVOKES_SEEN: AnalyticsRevokesSeen = { ids: [], latestAt: null };

/**
 * GOO-969: the analytics revokes the last ledger answer for `uid` shows, as a grant made now is
 * ordered after. None for another account, no account, or before the ledger has answered.
 */
export function analyticsRevokesSeen(uid: string | null): AnalyticsRevokesSeen {
  if (uid === null || uid !== account || !lastLedger) return NO_REVOKES_SEEN;
  return analyticsRevokesIn(lastLedger.rows);
}

/**
 * GOO-1015: the newest server revoke instant (ms) a grant made now for `uid` has seen: the last
 * answer's revoked analytics rows and its off marker. Null when that answer shows none; undefined
 * when there is no answer for `uid`, or it did not read the marker, so nothing can be claimed seen.
 */
export function analyticsRevokeSeenAt(uid: string | null): number | null | undefined {
  if (uid === null || uid !== account || !lastLedger || lastLedger.revokeMarker === undefined) return undefined;
  const instants = [analyticsRevokesIn(lastLedger.rows).latestAt, lastLedger.revokeMarker === null ? null : ledgerMs(lastLedger.revokeMarker)]
    .filter((ms): ms is number => ms !== null);
  return instants.length === 0 ? null : Math.max(...instants);
}

/**
 * GOO-969: the last ledger answer for `uid` holds an analytics revoke a grant's maker had not
 * seen (`seen`). False when there is no answer for `uid` to tell by: the server still checks.
 */
export function analyticsRevokeUnseen(uid: string, seen: readonly number[]): boolean {
  if (uid !== account || !lastLedger) return false;
  return hasUnseenAnalyticsRevoke(lastLedger.rows, seen);
}

/**
 * The account to ask about analytics after a claim (GOO-969): its ledger, just read, holds a live
 * grant a claim carried in and nothing of its own. Null otherwise.
 */
export function analyticsClaimAskDue(): string | null {
  // A ledger answer is only ever held for the current account, so lastLedger implies one.
  if (!lastLedger || state !== 'none') return null;
  return hasCarriedAnalyticsGrant(lastLedger.rows) ? account : null;
}

/**
 * The account to ask again for the current analytics text (GOO-1102): its ledger, just read, holds
 * a live grant of an earlier text and none of this one, so the gate is closed. Null otherwise.
 */
export function analyticsRegrantAskDue(): string | null {
  if (!lastLedger || state !== 'none') return null;
  return hasOutdatedAnalyticsGrant(lastLedger.rows, ANALYTICS_CONSENT_VERSION) ? account : null;
}

/**
 * GOO-1102: `uid` may hold an analytics grant a decline has to take back: the gate counts one, the
 * last ledger answer shows a live one of any text (an earlier one, or one a claim carried in), or
 * the ledger has not answered for `uid` yet, so nothing says there is none.
 */
export function analyticsGrantMayExist(uid: string): boolean {
  if (uid !== account || !lastLedger) return true;
  return state === 'granted' || hasLiveAnalyticsGrant(lastLedger.rows);
}

/** Called after each ledger answer for the current account. Returns the unsubscribe. */
export function onAnalyticsLedgerApplied(listener: () => void): () => void {
  ledgerListeners = [...ledgerListeners, listener];
  return () => {
    ledgerListeners = ledgerListeners.filter((candidate) => candidate !== listener);
  };
}

/** For the future consent UI: the person declined (or took back a decline) on this device. */
export function setAnalyticsConsentDeclined(declined: boolean): void {
  locallyDeclined = declined;
  recompute();
}

/** Test seam. */
export function resetAnalyticsConsentForTests(): void {
  state = 'none';
  transient = false;
  account = null;
  lastLedger = null;
  locallyDeclined = false;
  revokePendingFor = null;
  revokePendingGenerations = new Map();
  ledgerListeners = [];
  listeners = [];
  sink = null;
}
