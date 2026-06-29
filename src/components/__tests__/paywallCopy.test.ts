import { PRO_FEATURES, packageTypeLabel, ctaLabel } from '../paywallCopy';

describe('PRO_FEATURES', () => {
  it('has 5 features', () => {
    expect(PRO_FEATURES).toHaveLength(5);
  });

  it('includes Unlimited voice entries', () => {
    expect(PRO_FEATURES).toContain('Unlimited voice entries');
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
});
