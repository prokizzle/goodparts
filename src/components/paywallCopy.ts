import type { ProductsUnavailableReason } from '../revenuecat/productLoadReport';

/**
 * What the paywall says when the catalog is still empty after every retry
 * (GOO-513). Connection advice only when the SDK reported a network failure:
 * GOODPARTS-IOS-19 was a store with nothing to sell (the subscriptions had never
 * been submitted in App Store Connect), and "check your connection" sent people
 * after a problem they did not have. Try Again sits under every one of these.
 */
export const PLANS_UNAVAILABLE_NETWORK = "Plans couldn't be loaded right now. Check your connection and try again.";
export const PLANS_UNAVAILABLE_STORE = "Subscriptions aren't available on this device right now.";
export const PLANS_UNAVAILABLE_UNKNOWN = "Plans couldn't be loaded right now. Please try again.";

export function productsUnavailableMessage(reason: ProductsUnavailableReason | null): string {
  if (reason === 'network') return PLANS_UNAVAILABLE_NETWORK;
  return reason === 'store' ? PLANS_UNAVAILABLE_STORE : PLANS_UNAVAILABLE_UNKNOWN;
}

/**
 * Two bullets, both consequences of the one thing the entitlement actually
 * gates: recording past TRIAL_LIMIT entries (src/data/trial.ts, enforced at
 * RecordingProvider.tsx). Every other isPro consumer is UI chrome — the parts,
 * mentions and insights tabs render in full for free users today.
 *
 * "Every entry" is doing deliberate work in the second line: a free user gets
 * their first five entries read, a subscriber gets all of them. That is the
 * real difference, stated without implying a separate feature.
 *
 * Two true lines beat five where three are visibly false to anyone who has
 * opened the app. See paywallCopy.test.ts for what this list may not say.
 */
export const PRO_FEATURES = [
  'Speak as often as you need',
  'Every entry read for the parts inside it',
];

/** Maps a package type or product identifier to a human-readable label. */
export function packageTypeLabel(typeOrId: string): string {
  const u = typeOrId.toUpperCase();
  if (u === 'LIFETIME' || typeOrId.includes('lifetime')) return 'Lifetime';
  if (u === 'ANNUAL' || typeOrId.includes('annual')) return 'Annual';
  if (u === 'MONTHLY' || typeOrId.includes('monthly')) return 'Monthly';
  return typeOrId;
}

/**
 * CTA verb for the purchase button. Recurring plans → "Subscribe"; the one-time
 * lifetime product → "Get Lifetime" (never "Subscribe", which would misdescribe
 * a non-renewing purchase and risk App Review rejection). Annual says "Start free
 * trial" when the store offers this Apple ID the 3-day trial (goodparts-7sf).
 */
export function ctaLabel(typeOrId: string, trialOffered = false): string {
  const u = typeOrId.toUpperCase();
  if (u === 'LIFETIME' || typeOrId.includes('lifetime')) return 'Get Lifetime';
  if (trialOffered && packageTypeLabel(typeOrId) === 'Annual') return 'Start free trial';
  return 'Subscribe';
}
