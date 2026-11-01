/**
 * Store-specific purchase copy. The purchase flow is shared (RevenueCat, Decision 007);
 * the words are not — "App Store" on a Play install and Apple's 24-hour cancellation
 * clause under Google Play terms are both wrong, and store review reads this copy
 * (GOO-497). Pure: callers pass `Platform.OS`.
 */

export const GOOGLE_PLAY_SUBSCRIPTIONS_URL = 'https://play.google.com/store/account/subscriptions';

export interface ManageSubscriptionFallback {
  title: string;
  message: string;
  /** Where to send the user when the store's own sheet could not be shown; null on iOS. */
  url: string | null;
}

/** Shown when `Purchases.showManageSubscriptions()` throws. */
export function manageSubscriptionFallback(os: string): ManageSubscriptionFallback {
  if (os === 'android') {
    return {
      title: 'Unavailable',
      message: 'Manage your subscription from Google Play.',
      url: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
    };
  }
  return { title: 'Unavailable', message: 'Manage your subscription from the App Store.', url: null };
}

/**
 * The billing sentence under the paywall's plans. `trialPriceString` is the annual price when the
 * store offers this account the 3-day trial (revenuecat/annualTrialOffer.ts), else null. With it,
 * iOS states the trial clause App Store 3.1.2 asks for (goodparts-7sf, copy Nick approved
 * 2026-10-30), and Android its Google Play twin (goodparts-91h): the trial's length, which plan,
 * the price after it, when it is charged, auto-renew, and that cancelling happens in Google Play.
 * Play has no 24-hour rule, so none is stated.
 */
export function paywallBillingTerms(os: string, trialPriceString: string | null = null): string {
  if (os === 'android') {
    if (trialPriceString !== null) {
      return (
        'The 3-day free trial is on the Annual plan only. When it ends, your Google Play account is ' +
        `charged ${trialPriceString} for one year, unless you cancel in Google Play before the trial ` +
        `ends. After that, the subscription renews every year at ${trialPriceString} unless you cancel ` +
        'in Google Play before the renewal date. Cancel any time in Google Play › Payments & ' +
        'subscriptions › Subscriptions.'
      );
    }
    return (
      'Payment will be charged to your Google Play account. Your subscription renews ' +
      'automatically until you cancel it in Google Play; cancel before the renewal date to ' +
      'avoid being charged for the next period.'
    );
  }
  if (trialPriceString !== null) {
    return (
      'The 3-day free trial is on the Annual plan only. When it ends, your Apple ID account is ' +
      `charged ${trialPriceString} for one year, unless you cancel at least 24 hours before the trial ` +
      `ends. After that, the subscription renews every year at ${trialPriceString} unless canceled at ` +
      'least 24 hours before the end of the current period. Cancel any time in Settings › your name › ' +
      'Subscriptions.'
    );
  }
  return (
    'Payment will be charged to your Apple ID account. Subscription automatically renews ' +
    'unless canceled at least 24 hours before the end of the current period.'
  );
}
