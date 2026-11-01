import { ANDROID_PRODUCT_IDS, IOS_PRODUCT_IDS } from './productIds';

/**
 * The 3-day free trial on Annual (goodparts-7sf, decision 042; Android since goodparts-91h). The
 * paywall shows the trial's words only when this returns an offer, so the copy never promises a
 * trial the store would not apply.
 *
 * iOS: the store must carry exactly one free 3-day intro period on the annual product, and must say
 * this Apple ID is eligible for it. Anything else (no offer yet, an offer of another shape, an Apple
 * ID that had a trial, a failed check) shows today's paywall.
 *
 * Android: Play's offer `free-trial-3d` on the base plan `annual` (new customers only). Play hands
 * RevenueCat only the offers this Google account is eligible for, and `purchasePackage` buys the
 * product's `defaultOption`, the option with the longest free trial. So the trial is offered exactly
 * when that default option starts with one free 3-day phase; no eligibility call exists for Play
 * (RevenueCat's "Subscription offers" guide: the check "will not return a valid eligibility on
 * Android"). An account that had the trial, or an offer not yet live, leaves the base plan as the
 * default, and the paywall reads as before.
 */

/** `INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE`, held equal by the test. */
export const INTRO_ELIGIBLE = 2;

/** The trial's length the approved copy names. */
export const STORE_TRIAL_DAYS = 3;

export interface AnnualTrialOffer {
  readonly productIdentifier: string;
  /** The annual price the store charges when the trial ends, localized, e.g. "$34.99". */
  readonly priceString: string;
}

interface IntroPriceLike {
  readonly price: number;
  readonly cycles: number;
  readonly periodUnit: string;
  readonly periodNumberOfUnits: number;
}

/** The parts of RevenueCat's `PricingPhase` the trial check reads. */
interface PricingPhaseLike {
  readonly billingPeriod: { readonly iso8601: string };
  readonly billingCycleCount: number | null;
  readonly price: { readonly formatted: string; readonly amountMicros: number };
}

/** The parts of RevenueCat's `SubscriptionOption` the trial check reads (Google Play only). */
export interface SubscriptionOptionLike {
  readonly isBasePlan: boolean;
  readonly freePhase: PricingPhaseLike | null;
  readonly fullPricePhase: PricingPhaseLike | null;
}

export interface TrialProductLike {
  readonly identifier: string;
  readonly priceString: string;
  readonly introPrice?: IntroPriceLike | null | unknown;
  /** Google Play only: the option `purchasePackage` buys. Absent or null elsewhere. */
  readonly defaultOption?: SubscriptionOptionLike | null;
}

/** Play's ISO 8601 period for the free phase the approved copy names. */
const STORE_TRIAL_PERIOD = `P${STORE_TRIAL_DAYS}D`;

/** `Purchases.checkTrialOrIntroductoryPriceEligibility`, injected. */
export type TrialEligibilityCheck = (
  productIdentifiers: string[],
) => Promise<Record<string, { status: number }>>;

function isFreeTrial(intro: unknown): boolean {
  if (typeof intro !== 'object' || intro === null) return false;
  const { price, cycles, periodUnit, periodNumberOfUnits } = intro as IntroPriceLike;
  return price === 0 && cycles === 1 && periodUnit === 'DAY' && periodNumberOfUnits === STORE_TRIAL_DAYS;
}

/** The annual product as a trial offer, when the store carries the free 3-day intro on it. */
export function annualTrialCandidate(product: TrialProductLike | null | undefined): AnnualTrialOffer | null {
  if (!product || product.identifier !== IOS_PRODUCT_IDS.annual) return null;
  if (!isFreeTrial(product.introPrice)) return null;
  return { productIdentifier: product.identifier, priceString: product.priceString };
}

function isFreeTrialPhase(phase: PricingPhaseLike | null): boolean {
  if (phase === null) return false;
  return phase.price.amountMicros === 0 && phase.billingCycleCount === 1 && phase.billingPeriod.iso8601 === STORE_TRIAL_PERIOD;
}

/**
 * The annual product as a trial offer, when the option Play will buy starts with the free 3-day
 * phase. The price after the trial is the option's full-price phase: on Play the product's own
 * `priceString` reports the default option, which here starts free.
 */
export function androidAnnualTrialCandidate(product: TrialProductLike | null | undefined): AnnualTrialOffer | null {
  if (!product || product.identifier !== ANDROID_PRODUCT_IDS.annual) return null;
  const option = product.defaultOption;
  if (!option || option.isBasePlan || !isFreeTrialPhase(option.freePhase)) return null;
  if (option.fullPricePhase === null) return null;
  return { productIdentifier: product.identifier, priceString: option.fullPricePhase.price.formatted };
}

/** The trial this store account can start, or null. Never rejects. */
export async function readAnnualTrialOffer(
  os: string,
  products: readonly TrialProductLike[],
  check: TrialEligibilityCheck,
): Promise<AnnualTrialOffer | null> {
  if (os === 'android') return products.map(androidAnnualTrialCandidate).find((offer) => offer !== null) ?? null;
  if (os !== 'ios') return null;
  const candidate = products.map(annualTrialCandidate).find((offer) => offer !== null) ?? null;
  if (!candidate) return null;
  try {
    const answer = await check([candidate.productIdentifier]);
    return answer[candidate.productIdentifier]?.status === INTRO_ELIGIBLE ? candidate : null;
  } catch {
    // The SDK's own advice for an unknown status: show the offer without the trial.
    return null;
  }
}
