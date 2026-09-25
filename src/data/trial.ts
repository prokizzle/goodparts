// Free-trial gate, mirrored from the server-side submit_entry function
// (c_trial_limit = 5). Subscribed users are never trial-blocked. The client
// uses this to show the paywall BEFORE recording rather than after the entry is
// rejected at submit; the server still enforces it as the backstop.
export const TRIAL_LIMIT = 5;

export function isTrialBlocked(
  trialEntriesUsed: number,
  isPro: boolean,
  limit: number = TRIAL_LIMIT,
): boolean {
  if (isPro) return false;
  return trialEntriesUsed >= limit;
}

export interface TrialGateInputs {
  rcReady: boolean;
  rcError: string | null;
  productsUnavailable: boolean;
  /** Null when the server count has not been read for this account (GOO-547). */
  trialEntriesUsed: number | null;
  subscribed: boolean;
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
  const rcSettled = inputs.rcReady && !inputs.rcError;
  if (!rcSettled || inputs.productsUnavailable) return false;
  // An unread count fails open, like a provider failure above (GOO-547). Null exists only before
  // the first profile read answers for this account, which is mostly a new user's first session:
  // failing closed would put the paywall in front of someone with every free take unused. Failing
  // open costs a user who is really out of takes one attempt. The server refuses it with
  // `trial_exhausted`, which opens the paywall and keeps the recording on a failed card.
  if (inputs.trialEntriesUsed === null) return false;
  return isTrialBlocked(inputs.trialEntriesUsed, inputs.subscribed);
}

// The submit_entry RPC raises `trial_exhausted` (Postgres P0001) when a free
// user is over the cap. Backstop for when the client pre-check was stale.
export function isTrialExhaustedError(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { message?: unknown }).message === 'trial_exhausted'
  );
}

// Expected, by-design submit_entry gate rejections (handled by the paywall / a
// quota message) — NOT bugs, so they shouldn't be reported to Sentry as errors.
const EXPECTED_GATE_MESSAGES = new Set(['trial_exhausted', 'daily_quota_exceeded']);

export function isExpectedGateRejection(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  return EXPECTED_GATE_MESSAGES.has((e as { message?: string }).message ?? '');
}
