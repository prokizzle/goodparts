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
import {
  deriveAnalyticsConsent,
  registeredAnalyticsVersions,
  type AnalyticsConsentState,
} from './analyticsConsentState';
import type { LedgerConsent } from './consentLedgerState';

export type { AnalyticsConsentState };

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

const REGISTERED_VERSIONS = registeredAnalyticsVersions(disclosureRegistry.disclosures);

let state: AnalyticsConsentState = 'none';
/** The state came from an unreadable ledger, not from an answer. */
let transient = false;
let account: string | null = null;
let lastLedger: { readonly rows: readonly LedgerConsent[]; readonly processingWithdrawn: boolean } | null = null;
let locallyDeclined = false;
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

/** `unreadable`: the ledger was asked for this account and gave no answer. */
function recompute(unreadable = false): void {
  if (!lastLedger) {
    commit(locallyDeclined ? 'declined' : 'none', unreadable && !locallyDeclined);
    return;
  }
  commit(
    deriveAnalyticsConsent({
      rows: lastLedger.rows,
      registeredVersions: REGISTERED_VERSIONS,
      processingWithdrawn: lastLedger.processingWithdrawn,
      locallyDeclined,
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
  ledger: { readonly rows: readonly LedgerConsent[]; readonly processingWithdrawn: boolean } | null,
): void {
  if (uid !== account) return;
  lastLedger = ledger;
  recompute(ledger === null);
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
  listeners = [];
  sink = null;
}
