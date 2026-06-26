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
