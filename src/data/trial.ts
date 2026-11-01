import { withoutPostgrestDetail } from '../utils/errors';
import { DAILY_LIMIT_MESSAGE, SAVE_GATE_MESSAGE, STORE_TRIAL_SAVE_GATE_MESSAGE } from '../services/recordingFlowMessages';

// Free-trial gate, mirrored from the server-side submit_entry function
// (c_trial_limit = 5). Subscribed users are never trial-blocked. The client
// uses this to show the paywall BEFORE recording rather than after the entry is
// rejected at submit; the server still enforces it as the backstop.
export const TRIAL_LIMIT = 5;

/**
 * Which free model a platform runs (goodparts-7sf, decision 042). iOS and, since goodparts-91h,
 * Android: the store's 3-day trial on Annual, so recording takes a subscription (a trial is one)
 * from the first take. Only a platform with no store (web) still counts the five free entries. The
 * server keeps its limit of 5 as the backstop for when a RevenueCat outage lets a take through.
 */
export function usesStoreTrial(os: string): boolean {
  return os === 'ios' || os === 'android';
}

export function isTrialBlocked(
  trialEntriesUsed: number,
  isPro: boolean,
  limit: number = TRIAL_LIMIT,
): boolean {
  if (isPro) return false;
  return trialEntriesUsed >= limit;
}

export interface TrialGateInputs {
  /** `Platform.OS`: picks the free model (`usesStoreTrial`). */
  os: string;
  rcReady: boolean;
  rcError: string | null;
  productsUnavailable: boolean;
  /**
   * Whether RevenueCat holds this account's customer info. False while identification is pending
   * or after it failed, when `isPro` reads false whatever the account owns. Read on the store
   * platforms (`usesStoreTrial`); a platform counting free entries ignores it.
   */
  entitlementKnown: boolean;
  /** Null when the server count has not been read for this account (GOO-547). */
  trialEntriesUsed: number | null;
  subscribed: boolean;
  /**
   * The `paywall` kill switch (GOO-1019, services/killSwitches.ts). Off lets everyone through:
   * the server skips its trial check too, so nothing here may block a take.
   */
  paywallOn: boolean;
}

/**
 * Whether the record button should hit the paywall instead of recording (GOO-484).
 *
 * The gate only fires when RevenueCat is SETTLED and the catalog is not
 * KNOWN-UNAVAILABLE (`productsUnavailable` is set only after the retry ladder
 * exhausts — while products are still loading the gate stays closed on purpose,
 * since the paywall shows its loading state and failing open during every
 * cold-start load window would briefly bypass the gate for everyone). The app's
 * standing rule for a provider-level failure (rcError) is to skip the client gate and
 * let the server's `trial_exhausted` backstop enforce the limit; an exhausted catalog
 * load (`productsUnavailable`, set after the 5s/30s/120s retries) now follows the same
 * rule. The alternative — the previous behaviour — was a paywall with nothing to sell:
 * a hard lock with no path forward, which every Android build-12 session hit. Those
 * Android events filed under GOODPARTS-IOS-19 only because both binaries report through
 * one shared Sentry DSN: GOO-498 added the per-platform switch, but Android keeps
 * reporting into goodparts-ios until EXPO_PUBLIC_SENTRY_DSN_ANDROID is set in EAS
 * production. The iOS events in that issue have a separate, store-side cause (GOO-574,
 * via GOO-513). Failing open costs at worst a server-rejected take whose WAV is
 * retained on a failed card, retryable after the store recovers and the user subscribes.
 */
export function shouldBlockRecordingForTrial(inputs: TrialGateInputs): boolean {
  if (!inputs.paywallOn) return false;
  const rcSettled = inputs.rcReady && !inputs.rcError;
  if (!rcSettled || inputs.productsUnavailable) return false;
  // A store platform has no free entries to count: only a subscription, a trial included, records.
  // The checks above still fail open, as does an entitlement not yet read for this account, and the
  // server's limit of 5 bounds what an outage lets through.
  if (usesStoreTrial(inputs.os)) return inputs.entitlementKnown && !inputs.subscribed;
  // An unread count fails open, like a provider failure above (GOO-547). Null exists only before
  // the first profile read answers for this account, which is mostly a new user's first session:
  // failing closed would put the paywall in front of someone with every free take unused. Failing
  // open costs a user who is really out of takes one attempt. The server refuses it with
  // `trial_exhausted`, which opens the paywall and keeps the recording on a failed card.
  if (inputs.trialEntriesUsed === null) return false;
  return isTrialBlocked(inputs.trialEntriesUsed, inputs.subscribed);
}

// The rejection code a thrown admit error carries. Both admit paths throw supabase-js's error
// through fromPostgrestError, which appends the SQLSTATE, so what arrives is
// `trial_exhausted [code=P0001]`, never the bare code. Compared bare, neither check below ever
// matched a real refusal (GOO-764).
function rejectionCode(e: unknown): string {
  if (typeof e !== 'object' || e === null) return '';
  const message = (e as { message?: unknown }).message;
  return typeof message === 'string' ? withoutPostgrestDetail(message) : '';
}

// The submit_entry RPC raises `trial_exhausted` (Postgres P0001) when a free
// user is over the cap. Backstop for when the client pre-check was stale.
export function isTrialExhaustedError(e: unknown): boolean {
  return rejectionCode(e) === 'trial_exhausted';
}

// Expected, by-design submit_entry gate rejections (handled by the paywall / a
// quota message) — NOT bugs, so they shouldn't be reported to Sentry as errors.
// Each carries the failed card's copy. A Map rather than an object literal, so a
// code can never reach an inherited member such as `constructor`.
const GATE_REJECTION_COPY: ReadonlyMap<string, string> = new Map([
  ['trial_exhausted', SAVE_GATE_MESSAGE],
  // Subscribers hit the daily cap as well, so it cannot borrow the trial copy (GOO-764).
  ['daily_quota_exceeded', DAILY_LIMIT_MESSAGE],
]);
// A store platform has no free entries to run out of (goodparts-7sf, goodparts-91h): the same
// refusal, its own words.
const STORE_TRIAL_GATE_REJECTION_COPY: ReadonlyMap<string, string> = new Map([
  ...GATE_REJECTION_COPY,
  ['trial_exhausted', STORE_TRIAL_SAVE_GATE_MESSAGE],
]);

export function isExpectedGateRejection(e: unknown): boolean {
  return GATE_REJECTION_COPY.has(rejectionCode(e));
}

/** The failed card's copy for a gate rejection on `os` (`Platform.OS`), or null when `e` is not one. */
export function gateRejectionMessage(e: unknown, os: string): string | null {
  const copy = usesStoreTrial(os) ? STORE_TRIAL_GATE_REJECTION_COPY : GATE_REJECTION_COPY;
  return copy.get(rejectionCode(e)) ?? null;
}
