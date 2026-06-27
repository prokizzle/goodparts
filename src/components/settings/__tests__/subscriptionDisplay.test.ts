import { formatExpiry, formatSubscription } from '../subscriptionDisplay';

describe('formatExpiry', () => {
  it('formats an ISO date to "Mon D" in UTC', () => {
    expect(formatExpiry('2026-06-14T10:00:00Z')).toBe('Jun 14');
    expect(formatExpiry('2026-01-01T00:00:00Z')).toBe('Jan 1');
    expect(formatExpiry('2026-12-31T23:59:00Z')).toBe('Dec 31');
  });

  it('returns null for null or unparseable input', () => {
    expect(formatExpiry(null)).toBeNull();
    expect(formatExpiry('not-a-date')).toBeNull();
  });
});

describe('formatSubscription', () => {
  it('prompts an upgrade when not pro', () => {
    expect(formatSubscription({ isPro: false, productIdentifier: null, expirationDate: null })).toEqual({
      subtitle: 'Upgrade to unlock everything',
    });
  });

  it('labels a renewing subscription with plan + date and Active badge', () => {
    expect(
      formatSubscription({
        isPro: true,
        productIdentifier: 'com.feelingmindful.goodparts.annual',
        expirationDate: '2026-06-14T10:00:00Z',
      }),
    ).toEqual({ subtitle: 'Annual · Renews Jun 14', badge: 'Active' });
  });

  it('labels a lifetime entitlement (no expiry) without duplicating the word', () => {
    expect(
      formatSubscription({
        isPro: true,
        productIdentifier: 'com.feelingmindful.goodparts.lifetime',
        expirationDate: null,
      }),
    ).toEqual({ subtitle: 'Lifetime', badge: 'Active' });
  });

  it('keeps "· Lifetime" suffix when the plan name is not already Lifetime', () => {
    expect(
      formatSubscription({ isPro: true, productIdentifier: null, expirationDate: null }),
    ).toEqual({ subtitle: 'Plus · Lifetime', badge: 'Active' });
  });

  it('falls back to "Plus" when the product id is unknown', () => {
    expect(
      formatSubscription({ isPro: true, productIdentifier: null, expirationDate: '2026-06-14T10:00:00Z' }),
    ).toEqual({ subtitle: 'Plus · Renews Jun 14', badge: 'Active' });
  });
});
