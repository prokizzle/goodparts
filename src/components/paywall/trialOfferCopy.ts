/**
 * The paywall's words for the 3-day trial on Annual (goodparts-7sf), as Nick approved them on
 * 2026-10-30; Android reuses them as they are (goodparts-91h). Shown only when
 * revenuecat/annualTrialOffer.ts returns an offer; otherwise the paywall reads as it did before the
 * trial.
 */

/** The line under the wordmark when no trial is offered. */
export const PAYWALL_SUBHEADLINE = 'Unlimited entries. Keep meeting the parts of you that show up.';
/** The line under the wordmark when this store account can start the trial. */
export const TRIAL_SUBHEADLINE = 'Try it free for 3 days. Keep meeting the parts of you that show up.';

export function paywallSubheadline(trialOffered: boolean): string {
  return trialOffered ? TRIAL_SUBHEADLINE : PAYWALL_SUBHEADLINE;
}

/** The annual row's line under its price, with the store's localized annual price. */
export function trialPlanLine(priceString: string): string {
  return `3-day free trial, then ${priceString}/year`;
}
