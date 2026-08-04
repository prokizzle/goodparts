import { packageTypeLabel } from '../paywallCopy';

/**
 * Display rules for the plan cards. Pure so they can be tested without a store:
 * PaywallView renders from two different shapes — RevenueCat packages
 * (`pkg.packageType`) and, when getOfferings fails, bare products with only an
 * identifier — and both have to reach the same hierarchy.
 */

/**
 * A Map, not an object literal. These tables are indexed by strings that
 * originate at the store, and a plain object resolves inherited members: RANK
 * would answer `constructor` with a function, which `?? UNKNOWN_RANK` does not
 * catch — `??` guards only null and undefined. A function rank makes every
 * comparison in the sort NaN, silently leaving the order untouched and costing
 * annual the first position this module exists to give it.
 */
const RANK = new Map<string, number>([
  ['Annual', 0],
  ['Monthly', 1],
  ['Lifetime', 2],
]);
const UNKNOWN_RANK = 3;

/** Lower sorts earlier. Anything unrecognised goes last rather than vanishing. */
export function planRank(typeOrId: string): number {
  return RANK.get(packageTypeLabel(typeOrId)) ?? UNKNOWN_RANK;
}

/**
 * Annual, Monthly, Lifetime — deliberately, rather than whatever order the
 * offering happens to be configured as. Remote configuration nobody has set on
 * purpose should not decide the sheet's hierarchy, and the degraded getProducts
 * path has its own unrelated order.
 *
 * Stable within a rank, so unknown plans keep their incoming order.
 */
export function sortPlansForDisplay<T>(plans: readonly T[], keyOf: (plan: T) => string): T[] {
  return [...plans]
    .map((plan, index) => ({ plan, index, rank: planRank(keyOf(plan)) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.plan);
}

/**
 * Exactly one plan carries the primary treatment. Three buttons in
 * colors.primary means there is no primary button — the reader has to evaluate a
 * small recurring cost, a larger one, and an unpriced permanent commitment with
 * no default, seconds after being blocked from recording. The reliable failure
 * mode there is dismissal, not a downgrade to monthly.
 *
 * Annual also survives this audience's churn shape: inner work is cyclical, and
 * a monthly subscriber who goes quiet for three weeks cancels, while an annual
 * subscriber is still there when they come back.
 */
export function isRecommendedPlan(typeOrId: string): boolean {
  return packageTypeLabel(typeOrId) === 'Annual';
}

/** A Map for the same reason as RANK — see the note there. */
const PERIOD_SUFFIX = new Map<string, string>([
  ['P1W', 'a week'],
  ['P1M', 'a month'],
  ['P3M', 'every 3 months'],
  ['P6M', 'every 6 months'],
  ['P1Y', 'a year'],
]);

/**
 * The price with its billing period. Without this the annual card read "$34.99"
 * next to "$4.99" and scanned as the expensive option.
 *
 * "once" comes from the plan being lifetime, NOT from a null period: a
 * subscription whose subscriptionPeriod the store failed to populate would
 * otherwise be labelled a one-time purchase, which is a false billing claim and
 * an App Review risk. An unrecognised period falls back to the bare price rather
 * than guessing.
 */
export function formatPlanPrice(
  priceString: string,
  typeOrId: string,
  subscriptionPeriod: string | null,
): string {
  if (packageTypeLabel(typeOrId) === 'Lifetime') return `${priceString} once`;
  const suffix = subscriptionPeriod ? PERIOD_SUFFIX.get(subscriptionPeriod) : undefined;
  return suffix ? `${priceString} ${suffix}` : priceString;
}

/**
 * The per-month equivalence that makes annual legible, shown only where it adds
 * a comparison. Monthly would merely restate its own price; lifetime has no
 * monthly rate and the SDK reports null for it.
 *
 * pricePerMonthString comes from the SDK already formatted in the storefront's
 * currency. Never hand-compute it — dividing a price string breaks on every
 * non-USD storefront.
 */
export function formatPlanPriceDetail(
  typeOrId: string,
  pricePerMonthString: string | null,
): string | null {
  if (!pricePerMonthString) return null;
  if (packageTypeLabel(typeOrId) !== 'Annual') return null;
  return `About ${pricePerMonthString} a month`;
}
