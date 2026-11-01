import { INTRO_ELIGIBILITY_STATUS } from '@revenuecat/purchases-typescript-internal';
import {
  INTRO_ELIGIBLE,
  androidAnnualTrialCandidate,
  annualTrialCandidate,
  readAnnualTrialOffer,
  type SubscriptionOptionLike,
  type TrialEligibilityCheck,
} from '../annualTrialOffer';
import { ANDROID_PRODUCT_IDS, IOS_PRODUCT_IDS } from '../productIds';

const FREE_3_DAYS = { price: 0, priceString: '$0.00', cycles: 1, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3 };
const annual = (introPrice: unknown = FREE_3_DAYS) => ({
  identifier: IOS_PRODUCT_IDS.annual,
  priceString: '$34.99',
  introPrice,
});
const eligibility = (status: number): TrialEligibilityCheck =>
  jest.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { status, description: '' }])));

describe('INTRO_ELIGIBLE', () => {
  it('is the SDK enum value for an eligible user', () => {
    expect(INTRO_ELIGIBLE).toBe(INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE);
  });
});

describe('annualTrialCandidate', () => {
  it('is the annual product with its store price when its intro offer is one free 3-day trial', () => {
    expect(annualTrialCandidate(annual())).toEqual({ productIdentifier: IOS_PRODUCT_IDS.annual, priceString: '$34.99' });
  });

  it('is null for a product with no intro offer, so the paywall never promises a trial the store does not apply', () => {
    expect(annualTrialCandidate(annual(null))).toBeNull();
    expect(annualTrialCandidate({ identifier: IOS_PRODUCT_IDS.annual, priceString: '$34.99' })).toBeNull();
    expect(annualTrialCandidate(null)).toBeNull();
  });

  it('is null for any intro offer other than one free 3-day period, since the approved copy names exactly that', () => {
    expect(annualTrialCandidate(annual({ ...FREE_3_DAYS, price: 0.99 }))).toBeNull();
    expect(annualTrialCandidate(annual({ ...FREE_3_DAYS, periodNumberOfUnits: 7 }))).toBeNull();
    expect(annualTrialCandidate(annual({ ...FREE_3_DAYS, periodUnit: 'WEEK' }))).toBeNull();
    expect(annualTrialCandidate(annual({ ...FREE_3_DAYS, cycles: 2 }))).toBeNull();
  });

  it('is null for a product that is not the annual plan', () => {
    expect(annualTrialCandidate({ ...annual(), identifier: IOS_PRODUCT_IDS.monthly })).toBeNull();
  });
});

// Play's shape (goodparts-91h): the offer `free-trial-3d` on the base plan `annual`, as RevenueCat
// hands it back in `defaultOption`, the option `purchasePackage` buys.
const FREE_PHASE = {
  billingPeriod: { unit: 'DAY', value: 3, iso8601: 'P3D' },
  recurrenceMode: 2,
  billingCycleCount: 1,
  price: { formatted: '$0.00', amountMicros: 0, currencyCode: 'USD' },
  offerPaymentMode: 'FREE_TRIAL',
};
const FULL_PHASE = {
  billingPeriod: { unit: 'YEAR', value: 1, iso8601: 'P1Y' },
  recurrenceMode: 1,
  billingCycleCount: null,
  price: { formatted: '$34.99', amountMicros: 34_990_000, currencyCode: 'USD' },
  offerPaymentMode: null,
};
const trialOption = (freePhase: unknown = FREE_PHASE): SubscriptionOptionLike & { id: string; pricingPhases: unknown[] } => ({
  id: 'annual:free-trial-3d',
  isBasePlan: false,
  freePhase: freePhase as SubscriptionOptionLike['freePhase'],
  fullPricePhase: FULL_PHASE,
  pricingPhases: freePhase ? [freePhase, FULL_PHASE] : [FULL_PHASE],
});
const basePlanOption = { id: 'annual', isBasePlan: true, freePhase: null, fullPricePhase: FULL_PHASE, pricingPhases: [FULL_PHASE] };
const playAnnual = (defaultOption: unknown = trialOption()) => ({
  identifier: ANDROID_PRODUCT_IDS.annual,
  priceString: '$34.99',
  introPrice: null,
  defaultOption: defaultOption as SubscriptionOptionLike | null,
});

describe('androidAnnualTrialCandidate', () => {
  it('is the annual product with its full price when the option Play will buy starts with one free 3-day phase', () => {
    expect(androidAnnualTrialCandidate(playAnnual())).toEqual({ productIdentifier: ANDROID_PRODUCT_IDS.annual, priceString: '$34.99' });
  });

  it('reads the price after the trial from the full-price phase, not the product price, which Play reports from the default option', () => {
    const product = { ...playAnnual(), priceString: '$0.00' };
    expect(androidAnnualTrialCandidate(product)?.priceString).toBe('$34.99');
  });

  it('is null when Play picked the base plan: this account is not eligible, or the offer is not live', () => {
    expect(androidAnnualTrialCandidate(playAnnual(basePlanOption))).toBeNull();
    expect(androidAnnualTrialCandidate(playAnnual(null))).toBeNull();
    expect(androidAnnualTrialCandidate({ identifier: ANDROID_PRODUCT_IDS.annual, priceString: '$34.99' })).toBeNull();
    expect(androidAnnualTrialCandidate(null)).toBeNull();
  });

  it('is null for a free phase of any other shape, since the approved copy names exactly 3 days', () => {
    expect(androidAnnualTrialCandidate(playAnnual(trialOption({ ...FREE_PHASE, billingPeriod: { unit: 'DAY', value: 7, iso8601: 'P7D' } })))).toBeNull();
    expect(androidAnnualTrialCandidate(playAnnual(trialOption({ ...FREE_PHASE, billingPeriod: { unit: 'WEEK', value: 1, iso8601: 'P1W' } })))).toBeNull();
    expect(androidAnnualTrialCandidate(playAnnual(trialOption({ ...FREE_PHASE, price: { ...FREE_PHASE.price, amountMicros: 990_000 } })))).toBeNull();
    expect(androidAnnualTrialCandidate(playAnnual(trialOption({ ...FREE_PHASE, billingCycleCount: 2 })))).toBeNull();
  });

  it('is null for an offer with no free phase at all, such as a discounted first year', () => {
    expect(androidAnnualTrialCandidate(playAnnual(trialOption(null)))).toBeNull();
  });

  it('is null without a full-price phase to name the price after the trial', () => {
    expect(androidAnnualTrialCandidate(playAnnual({ ...trialOption(), fullPricePhase: null }))).toBeNull();
  });

  it('is null for the monthly plan and for an App Store product', () => {
    expect(androidAnnualTrialCandidate({ ...playAnnual(), identifier: ANDROID_PRODUCT_IDS.monthly })).toBeNull();
    expect(androidAnnualTrialCandidate({ ...annual(), defaultOption: trialOption() })).toBeNull();
  });
});

describe('readAnnualTrialOffer', () => {
  it('offers the trial on iOS only when the store says this Apple ID is eligible', async () => {
    const check = eligibility(INTRO_ELIGIBLE);
    await expect(readAnnualTrialOffer('ios', [annual()], check)).resolves.toEqual({
      productIdentifier: IOS_PRODUCT_IDS.annual,
      priceString: '$34.99',
    });
    expect(check).toHaveBeenCalledWith([IOS_PRODUCT_IDS.annual]);
  });

  it('offers nothing to an ineligible or unknown Apple ID', async () => {
    for (const status of [
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_INELIGIBLE,
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_UNKNOWN,
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_NO_INTRO_OFFER_EXISTS,
    ]) {
      await expect(readAnnualTrialOffer('ios', [annual()], eligibility(status))).resolves.toBeNull();
    }
  });

  it('offers nothing when the answer does not name the product', async () => {
    await expect(readAnnualTrialOffer('ios', [annual()], jest.fn(async () => ({})))).resolves.toBeNull();
  });

  it('offers nothing when the eligibility check fails', async () => {
    const check = jest.fn(async () => {
      throw new Error('store unreachable');
    });
    await expect(readAnnualTrialOffer('ios', [annual()], check)).resolves.toBeNull();
  });

  it('never asks the store on Android: Play already left out every offer this account cannot have (goodparts-91h)', async () => {
    const check = eligibility(INTRO_ELIGIBLE);
    await expect(readAnnualTrialOffer('android', [playAnnual()], check)).resolves.toEqual({
      productIdentifier: ANDROID_PRODUCT_IDS.annual,
      priceString: '$34.99',
    });
    await expect(readAnnualTrialOffer('android', [playAnnual(null)], check)).resolves.toBeNull();
    await expect(readAnnualTrialOffer('android', [annual()], check)).resolves.toBeNull();
    await expect(readAnnualTrialOffer('android', [], check)).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('offers nothing on a platform with no store, without asking', async () => {
    const check = eligibility(INTRO_ELIGIBLE);
    await expect(readAnnualTrialOffer('web', [annual(), playAnnual()], check)).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('never asks when no plan carries the trial', async () => {
    const check = eligibility(INTRO_ELIGIBLE);
    await expect(readAnnualTrialOffer('ios', [annual(null)], check)).resolves.toBeNull();
    await expect(readAnnualTrialOffer('ios', [], check)).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
