import {
  PLANS_UNAVAILABLE_NETWORK,
  PLANS_UNAVAILABLE_STORE,
  PLANS_UNAVAILABLE_UNKNOWN,
  PRO_FEATURES,
  packageTypeLabel,
  ctaLabel,
  productsUnavailableMessage,
} from '../paywallCopy';

describe('productsUnavailableMessage', () => {
  it('gives connection advice for a network failure', () => {
    expect(productsUnavailableMessage('network')).toBe(PLANS_UNAVAILABLE_NETWORK);
    expect(PLANS_UNAVAILABLE_NETWORK).toMatch(/connection/);
  });

  /**
   * GOO-513: every capture in GOODPARTS-IOS-19 was a store-side condition (the
   * subscriptions had never been submitted in App Store Connect). Telling that
   * user to check their connection sends them after a problem they do not have.
   */
  it('never gives connection advice for anything but a network failure', () => {
    for (const reason of ['store', 'unknown', null] as const) {
      expect(productsUnavailableMessage(reason)).not.toMatch(/connection/i);
    }
  });

  it('says subscriptions are not available on this device for store and configuration failures', () => {
    expect(productsUnavailableMessage('store')).toBe(PLANS_UNAVAILABLE_STORE);
    expect(PLANS_UNAVAILABLE_STORE).toMatch(/Subscriptions aren't available on this device right now/);
  });

  it('falls back to a plain retry prompt for an unknown or missing reason', () => {
    expect(productsUnavailableMessage('unknown')).toBe(PLANS_UNAVAILABLE_UNKNOWN);
    expect(productsUnavailableMessage(null)).toBe(PLANS_UNAVAILABLE_UNKNOWN);
  });
});

describe('PRO_FEATURES', () => {
  /**
   * Exactly one capability is gated behind the entitlement: recording past
   * TRIAL_LIMIT entries. Every other isPro consumer is UI chrome — the top-bar
   * pill (JournalTopBarActions.tsx:35), the Settings subtitle
   * (subscriptionDisplay.ts:25), and the paywall's own auto-dismiss
   * (PaywallView.tsx:46). The parts, mentions and insights tabs render in full
   * for free users.
   *
   * So every bullet here has to be a consequence of the entry cap. The previous
   * list claimed "Full parts map" and "Historical insights", both of which a
   * free user already browses, and the only test guarding it asserted the array
   * had five elements.
   */
  it('describes only what the entitlement actually unlocks', () => {
    expect(PRO_FEATURES).toEqual([
      'Speak as often as you need',
      'Every entry read for the parts inside it',
    ]);
  });

  /**
   * Words the brand does not use. "Advanced IFS analysis" shipped for months and
   * broke this on both counts: it was ungated, and "analysis" is the clinical
   * register this product deliberately avoids.
   */
  it.each([
    ['analy', /\banaly[sz]/i],
    ['track', /\btrack/i],
    ['log', /\blog(ging|ged|s)?\b/i],
    ['optimi', /\boptimi[sz]/i],
    ['achieve', /\bachieve/i],
    ['hack', /\bhack/i],
  ])('avoids off-brand word: %s', (_label, pattern) => {
    for (const feature of PRO_FEATURES) {
      expect(feature).not.toMatch(pattern);
    }
  });

  it('promises no support tier the product has not committed to staffing', () => {
    for (const feature of PRO_FEATURES) {
      expect(feature).not.toMatch(/support/i);
    }
  });
});

describe('packageTypeLabel', () => {
  it('returns Lifetime for LIFETIME type', () => {
    expect(packageTypeLabel('LIFETIME')).toBe('Lifetime');
  });

  it('returns Annual for ANNUAL type', () => {
    expect(packageTypeLabel('ANNUAL')).toBe('Annual');
  });

  it('returns Monthly for MONTHLY type', () => {
    expect(packageTypeLabel('MONTHLY')).toBe('Monthly');
  });

  it('matches identifiers containing lifetime/annual/monthly', () => {
    expect(packageTypeLabel('com.feelingmindful.goodparts.lifetime')).toBe('Lifetime');
    expect(packageTypeLabel('com.feelingmindful.goodparts.annual')).toBe('Annual');
    expect(packageTypeLabel('com.feelingmindful.goodparts.monthly')).toBe('Monthly');
  });

  it('returns the original string for unknown types', () => {
    expect(packageTypeLabel('UNKNOWN')).toBe('UNKNOWN');
  });
});

describe('ctaLabel', () => {
  it('returns Get Lifetime for the lifetime product (type + identifier)', () => {
    expect(ctaLabel('LIFETIME')).toBe('Get Lifetime');
    expect(ctaLabel('com.feelingmindful.goodparts.lifetime')).toBe('Get Lifetime');
  });

  it('returns Subscribe for recurring plans and anything else', () => {
    expect(ctaLabel('ANNUAL')).toBe('Subscribe');
    expect(ctaLabel('MONTHLY')).toBe('Subscribe');
    expect(ctaLabel('com.feelingmindful.goodparts.annual')).toBe('Subscribe');
    expect(ctaLabel('UNKNOWN')).toBe('Subscribe');
  });

  // goodparts-7sf: the trial is on Annual only, and only where the store offers it to this Apple ID.
  it("says 'Start free trial' on Annual when the trial is offered, and 'Subscribe' everywhere else", () => {
    expect(ctaLabel('ANNUAL', true)).toBe('Start free trial');
    expect(ctaLabel('com.feelingmindful.goodparts.annual', true)).toBe('Start free trial');
    expect(ctaLabel('MONTHLY', true)).toBe('Subscribe');
    expect(ctaLabel('LIFETIME', true)).toBe('Get Lifetime');
    expect(ctaLabel('ANNUAL', false)).toBe('Subscribe');
  });
});
