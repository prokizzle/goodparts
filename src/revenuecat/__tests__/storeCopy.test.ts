import {
  GOOGLE_PLAY_SUBSCRIPTIONS_URL,
  manageSubscriptionFallback,
  paywallBillingTerms,
} from '../storeCopy';

// GOO-497: the features worked on Android; the words did not. "App Store" on a Play
// install and Apple's 24-hour cancellation clause under Google Play terms are both
// wrong, and store review reads that copy.
describe('manageSubscriptionFallback', () => {
  it('sends Android users to Google Play, with a link to the subscriptions page', () => {
    expect(manageSubscriptionFallback('android')).toEqual({
      title: 'Unavailable',
      message: 'Manage your subscription from Google Play.',
      url: GOOGLE_PLAY_SUBSCRIPTIONS_URL,
    });
    expect(GOOGLE_PLAY_SUBSCRIPTIONS_URL).toBe('https://play.google.com/store/account/subscriptions');
  });

  it('keeps the App Store wording on iOS, with no link', () => {
    expect(manageSubscriptionFallback('ios')).toEqual({
      title: 'Unavailable',
      message: 'Manage your subscription from the App Store.',
      url: null,
    });
  });
});

describe('paywallBillingTerms', () => {
  it('names Google Play and describes Play renewal terms on Android', () => {
    const terms = paywallBillingTerms('android');
    expect(terms).toContain('Google Play');
    expect(terms).not.toMatch(/24 hours|Apple/);
    expect(terms).toMatch(/renews automatically/i);
    expect(terms).toMatch(/cancel/i);
  });

  it('keeps the Apple ID account and the 24-hour clause on iOS', () => {
    const terms = paywallBillingTerms('ios');
    expect(terms).toContain('Apple ID');
    expect(terms).toContain('24 hours');
    expect(terms).not.toContain('Google Play');
  });
});

// goodparts-7sf: the iOS trial clause, exactly as Nick approved it on 2026-10-30 (App Store 3.1.2:
// the trial's length, which plan, the price after it, when it is charged, auto-renew, how to cancel).
describe('paywallBillingTerms with the iOS annual trial', () => {
  const APPROVED =
    'The 3-day free trial is on the Annual plan only. When it ends, your Apple ID account is charged $34.99 ' +
    'for one year, unless you cancel at least 24 hours before the trial ends. After that, the subscription ' +
    'renews every year at $34.99 unless canceled at least 24 hours before the end of the current period. ' +
    'Cancel any time in Settings › your name › Subscriptions.';

  it('states the trial clause, with the store price, when the trial is offered', () => {
    expect(paywallBillingTerms('ios', '$34.99')).toBe(APPROVED);
  });

  it('uses the localized store price', () => {
    expect(paywallBillingTerms('ios', '34,99 €')).toContain('charged 34,99 € for one year');
  });

  it("keeps today's iOS sentence when no trial is offered", () => {
    expect(paywallBillingTerms('ios', null)).toBe(paywallBillingTerms('ios'));
    expect(paywallBillingTerms('ios')).toBe(
      'Payment will be charged to your Apple ID account. Subscription automatically renews ' +
        'unless canceled at least 24 hours before the end of the current period.',
    );
  });

  it("keeps today's Android sentence when no trial is offered", () => {
    expect(paywallBillingTerms('android', null)).toBe(paywallBillingTerms('android'));
  });
});

// goodparts-91h: the Google Play twin of the iOS clause. Play has no 24-hour rule, so none is
// stated; cancelling happens in Google Play. DRAFT until Nick approves the exact words.
describe('paywallBillingTerms with the Android annual trial', () => {
  const ANDROID_TRIAL_TERMS =
    'The 3-day free trial is on the Annual plan only. When it ends, your Google Play account is charged $34.99 ' +
    'for one year, unless you cancel in Google Play before the trial ends. After that, the subscription renews ' +
    'every year at $34.99 unless you cancel in Google Play before the renewal date. Cancel any time in Google Play ' +
    '› Payments & subscriptions › Subscriptions.';

  it('states the trial clause, with the store price, when Play offers the trial', () => {
    const terms = paywallBillingTerms('android', '$34.99');
    expect(terms).toBe(ANDROID_TRIAL_TERMS);
    expect(terms).not.toMatch(/24 hours|Apple/);
  });

  it('carries whatever price string the store gave', () => {
    expect(paywallBillingTerms('android', '34,99 €')).toContain('charged 34,99 € for one year');
  });
});
