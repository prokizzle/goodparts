import { PAYWALL_SUBHEADLINE, TRIAL_SUBHEADLINE, paywallSubheadline, trialPlanLine } from '../trialOfferCopy';

// goodparts-7sf: the copy Nick approved on 2026-10-30, shown only when the store offers this Apple ID
// the annual trial (revenuecat/annualTrialOffer.ts).
describe('the trial paywall copy', () => {
  it('opens with the trial when it is offered', () => {
    expect(TRIAL_SUBHEADLINE).toBe('Try it free for 3 days. Keep meeting the parts of you that show up.');
    expect(paywallSubheadline(true)).toBe(TRIAL_SUBHEADLINE);
  });

  it("keeps today's subheadline when it is not", () => {
    expect(PAYWALL_SUBHEADLINE).toBe('Unlimited entries. Keep meeting the parts of you that show up.');
    expect(paywallSubheadline(false)).toBe(PAYWALL_SUBHEADLINE);
  });

  it('gives the annual row its trial line, with the store price', () => {
    expect(trialPlanLine('$34.99')).toBe('3-day free trial, then $34.99/year');
  });
});
