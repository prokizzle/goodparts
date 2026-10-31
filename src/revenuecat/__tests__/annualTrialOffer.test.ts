import { INTRO_ELIGIBILITY_STATUS } from '@revenuecat/purchases-typescript-internal';
import {
  INTRO_ELIGIBLE,
  annualTrialCandidate,
  readAnnualTrialOffer,
  type TrialEligibilityCheck,
} from '../annualTrialOffer';
import { IOS_PRODUCT_IDS } from '../productIds';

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

  it('never asks on Android, which keeps the five free entries (goodparts-9yw)', async () => {
    const check = eligibility(INTRO_ELIGIBLE);
    await expect(readAnnualTrialOffer('android', [annual()], check)).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('never asks when no plan carries the trial', async () => {
    const check = eligibility(INTRO_ELIGIBLE);
    await expect(readAnnualTrialOffer('ios', [annual(null)], check)).resolves.toBeNull();
    await expect(readAnnualTrialOffer('ios', [], check)).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
