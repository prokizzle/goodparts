/**
 * The funnel's call-site API (GOO-776). Each function names one product moment; each capture goes
 * through `trackFunnel`, which sends only with analytics consent `granted` and the account's
 * identify landed, and otherwise drops the event. Nothing is held back for later.
 */
import { analyticsConsentState } from './analyticsConsent';
import { claimAnalyticsOnce, readAnalyticsOnce } from './analyticsOnce';
import { parseSessionSource, purchaseProps, type JournalHistory } from './funnelEventProps';
import {
  captureGoodPartsMetric,
  isPostHogCaptureOpen,
  onPostHogCaptureOpen,
  postHogIdentitySettled,
} from './posthog';
import type { FunnelEventProperties, PaywallSource, SafePostHogEventName, SessionSource } from './posthogEvents';

/**
 * Send `event` if consent is granted now and still is once identity settles. Resolves whether it
 * was handed to PostHog. Never rejects.
 */
export async function trackFunnel<E extends SafePostHogEventName>(
  event: E,
  properties: FunnelEventProperties<E>,
): Promise<boolean> {
  if (analyticsConsentState() !== 'granted') return false;
  await postHogIdentitySettled();
  return captureGoodPartsMetric(event, properties);
}

let coldStartCounted = false;

/**
 * `app_opened` with `cold_start`, once per JS process, at the first moment this process can send
 * it: consent granted AND the account's identify landed. The grant and the identify race at cold
 * start (the ledger read against the RevenueCat provider's sync), so the wait is on captures
 * opening, not on the consent change, and the process counts it only once it was handed to
 * PostHog. A process that never gets there sends nothing. Returns a stop for the wait.
 */
export function armColdStartAppOpened(): () => void {
  if (coldStartCounted) return () => {};
  const attempt = (): void => {
    if (!coldStartCounted && !captureGoodPartsMetric('app_opened', { source: 'cold_start' })) return;
    coldStartCounted = true;
    stop();
  };
  // Never heard synchronously, so `attempt` cannot run before `stop` is assigned.
  const stop = onPostHogCaptureOpen(attempt);
  if (isPostHogCaptureOpen()) attempt();
  return stop;
}

export function trackAppResumed(): void {
  void trackFunnel('app_opened', { source: 'resume' });
}

/** Once per install, after onboarding is marked complete. */
export async function trackOnboardingCompleted(): Promise<void> {
  if (await claimAnalyticsOnce('onboarding_completed')) await trackFunnel('onboarding_completed', {});
}

/** Stored in place of a source when the first-session flags were set for a returning user. */
const RETURNING_USER = 'returning';

/**
 * The first take of this install starts recording. A user with journal history is not on their
 * first session (an OTA reaching an existing install): both flags are set and nothing is sent.
 * While the history is unknown (the journal has not loaded) nothing is claimed, so a returning
 * user is never counted as new; the next take decides. Otherwise the flag stores the take's
 * source, which the completion reads.
 */
export async function trackFirstSessionStarted(source: SessionSource, history: JournalHistory): Promise<void> {
  if (history === 'unknown') return;
  if (history === 'some') {
    await claimAnalyticsOnce('first_session_started', RETURNING_USER);
    await claimAnalyticsOnce('first_session_completed', RETURNING_USER);
    return;
  }
  if (await claimAnalyticsOnce('first_session_started', source)) {
    await trackFunnel('first_session_started', { source });
  }
}

/**
 * An entry was saved. The first save after a counted first start completes that session, with
 * the start's source; a save with no counted start completes nothing.
 */
export async function trackFirstSessionCompleted(): Promise<void> {
  const source = parseSessionSource(await readAnalyticsOnce('first_session_started'));
  if (!source) return;
  if (await claimAnalyticsOnce('first_session_completed')) {
    await trackFunnel('first_session_completed', { source });
  }
}

export function trackPaywallViewed(source: PaywallSource): void {
  void trackFunnel('paywall_viewed', { source });
}

export function trackPurchaseStarted(productIdentifier: string | null): void {
  void trackFunnel('purchase_started', purchaseProps(productIdentifier));
}

export function trackPurchaseCompleted(productIdentifier: string | null): void {
  void trackFunnel('purchase_completed', purchaseProps(productIdentifier));
}

export function trackPurchaseRestored(productIdentifier: string | null): void {
  void trackFunnel('purchase_restored', purchaseProps(productIdentifier));
}

/** Test seam. */
export function resetFunnelMetricsForTests(): void {
  coldStartCounted = false;
}
