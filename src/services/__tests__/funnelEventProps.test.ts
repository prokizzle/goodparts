import {
  entitlementProductIdentifier,
  funnelProductId,
  journalHistory,
  isResumeTransition,
  parseSessionSource,
  paywallItemProductIdentifier,
  purchaseProps,
  sessionSourceFor,
} from '../funnelEventProps';

describe('sessionSourceFor', () => {
  it('is insight for a reflection on an insight', () => {
    expect(sessionSourceFor({ promptId: null, subjectKind: 'insight' })).toBe('insight');
  });

  it('is prompt for a server prompt or a local prompt card', () => {
    expect(sessionSourceFor({ promptId: 'p-1' })).toBe('prompt');
    expect(sessionSourceFor({ promptId: null, promptKey: 'local:3' })).toBe('prompt');
  });

  it('is journal for Speak freely and for reflections on a part, a mention or an entry', () => {
    expect(sessionSourceFor({ promptId: null })).toBe('journal');
    for (const subjectKind of ['part', 'mention', 'entry', null]) {
      expect(sessionSourceFor({ promptId: null, promptKey: null, subjectKind })).toBe('journal');
    }
  });
});

describe('journalHistory', () => {
  it('is some with entries on screen or the server’s count, loaded or not', () => {
    expect(journalHistory({ entries: [{}], trialEntriesUsed: 0, loadsApplied: 0 })).toBe('some');
    expect(journalHistory({ entries: [], trialEntriesUsed: 2, loadsApplied: 0 })).toBe('some');
  });

  it('is none only once a load has applied and found nothing', () => {
    expect(journalHistory({ entries: [], trialEntriesUsed: null, loadsApplied: 1 })).toBe('none');
    expect(journalHistory({ entries: [], trialEntriesUsed: 0, loadsApplied: 3 })).toBe('none');
  });

  it('is unknown while nothing has loaded, including after a failed first load', () => {
    expect(journalHistory({ entries: [], trialEntriesUsed: null, loadsApplied: 0 })).toBe('unknown');
    expect(journalHistory({})).toBe('unknown');
  });
});

describe('parseSessionSource', () => {
  it('accepts only a session source', () => {
    expect(parseSessionSource('prompt')).toBe('prompt');
    expect(parseSessionSource('returning')).toBeNull();
    expect(parseSessionSource(null)).toBeNull();
  });
});

describe('funnelProductId and purchaseProps', () => {
  it('maps the two products, with or without a Play base plan', () => {
    expect(purchaseProps('com.feelingmindful.goodparts.annual')).toEqual({
      product_id: 'com.feelingmindful.goodparts.annual',
      period: 'annual',
    });
    expect(purchaseProps('com.feelingmindful.goodparts.monthly:monthly')).toEqual({
      product_id: 'com.feelingmindful.goodparts.monthly',
      period: 'monthly',
    });
  });

  it('maps the Play products by their base plan (goodparts-9yw)', () => {
    expect(purchaseProps('goodparts_pro:annual')).toEqual({ product_id: 'goodparts_pro.annual', period: 'annual' });
    expect(purchaseProps('goodparts_pro:monthly')).toEqual({ product_id: 'goodparts_pro.monthly', period: 'monthly' });
    // The subscription without a base plan names no period.
    expect(funnelProductId('goodparts_pro')).toBe('other');
  });

  it('names a restored entitlement by its Play base plan too (goodparts-9yw review)', () => {
    // Android: EntitlementInfo carries the subscription and the base plan apart.
    expect(entitlementProductIdentifier({ productIdentifier: 'goodparts_pro', productPlanIdentifier: 'annual' })).toBe(
      'goodparts_pro:annual',
    );
    expect(purchaseProps(entitlementProductIdentifier({ productIdentifier: 'goodparts_pro', productPlanIdentifier: 'monthly' }))).toEqual({
      product_id: 'goodparts_pro.monthly',
      period: 'monthly',
    });
    // iOS: no base plan.
    expect(
      entitlementProductIdentifier({ productIdentifier: 'com.feelingmindful.goodparts.annual', productPlanIdentifier: null }),
    ).toBe('com.feelingmindful.goodparts.annual');
    expect(entitlementProductIdentifier({ productIdentifier: 'goodparts_pro' })).toBe('goodparts_pro');
  });

  it('reports anything else, or nothing, as other', () => {
    expect(purchaseProps('rc_promo_goodparts_lifetime')).toEqual({ product_id: 'other', period: 'other' });
    expect(funnelProductId(null)).toBe('other');
    expect(funnelProductId(undefined)).toBe('other');
    expect(funnelProductId('other')).toBe('other');
  });

  it('carries only product_id and period', () => {
    expect(Object.keys(purchaseProps('com.feelingmindful.goodparts.annual'))).toEqual(['product_id', 'period']);
  });
});

describe('paywallItemProductIdentifier', () => {
  it('reads a package’s product, or a bare product', () => {
    expect(paywallItemProductIdentifier({ packageType: 'ANNUAL', identifier: '$rc_annual', product: { identifier: 'a' } })).toBe('a');
    expect(paywallItemProductIdentifier({ identifier: 'b' })).toBe('b');
  });

  it('is null for anything unreadable', () => {
    expect(paywallItemProductIdentifier(null)).toBeNull();
    expect(paywallItemProductIdentifier('a')).toBeNull();
    expect(paywallItemProductIdentifier({ packageType: 'ANNUAL', product: null })).toBeNull();
    expect(paywallItemProductIdentifier({ identifier: 7 })).toBeNull();
  });
});

describe('isResumeTransition', () => {
  it('counts only background to active', () => {
    expect(isResumeTransition('background', 'active')).toBe(true);
    expect(isResumeTransition('inactive', 'active')).toBe(false);
    expect(isResumeTransition('active', 'background')).toBe(false);
    expect(isResumeTransition(null, 'active')).toBe(false);
  });
});
