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
