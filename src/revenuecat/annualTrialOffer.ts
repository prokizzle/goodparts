import { IOS_PRODUCT_IDS } from './productIds';

/**
 * The iOS 3-day free trial on Annual (goodparts-7sf, decision 042). The paywall shows the trial's
 * words only when this returns an offer: the store must carry exactly one free 3-day intro period
 * on the annual product, and must say this Apple ID is eligible for it. Anything else (no offer
 * yet, an offer of another shape, an Apple ID that had a trial, a failed check, Android) shows
 * today's paywall, so the copy never promises a trial the store would not apply.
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

export interface TrialProductLike {
  readonly identifier: string;
  readonly priceString: string;
  readonly introPrice?: IntroPriceLike | null | unknown;
}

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

/** The trial this Apple ID can start, or null. Never rejects. */
export async function readAnnualTrialOffer(
  os: string,
  products: readonly TrialProductLike[],
  check: TrialEligibilityCheck,
): Promise<AnnualTrialOffer | null> {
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
