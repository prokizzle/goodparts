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
    ).toEqual({ subtitle: 'Pro · Lifetime', badge: 'Active' });
  });

  it('falls back to "Pro" when there is no product id', () => {
    expect(
      formatSubscription({ isPro: true, productIdentifier: null, expirationDate: '2026-06-14T10:00:00Z' }),
    ).toEqual({ subtitle: 'Pro · Renews Jun 14', badge: 'Active' });
  });

  // The case above only covers a MISSING id. This one covers an id we have but cannot
  // name, which is the one that reaches the user as a raw string if the fallback is
  // written as a null check: packageTypeLabel returns an unrecognized identifier
  // unchanged, so a new store product would otherwise render its own id in Settings.
  it('falls back to "Pro" for a product id it cannot name, rather than showing the raw id', () => {
    expect(
      formatSubscription({
        isPro: true,
        productIdentifier: 'com.feelingmindful.goodparts.weekly',
        expirationDate: '2026-06-14T10:00:00Z',
      }),
    ).toEqual({ subtitle: 'Pro · Renews Jun 14', badge: 'Active' });
  });

  it('still names the plans it does recognise', () => {
    expect(
      formatSubscription({ isPro: true, productIdentifier: 'MONTHLY', expirationDate: '2026-06-14T10:00:00Z' }),
    ).toEqual({ subtitle: 'Monthly · Renews Jun 14', badge: 'Active' });
  });

  it('names a Play plan from its subscription and base plan (goodparts-9yw)', () => {
    expect(
      formatSubscription({ isPro: true, productIdentifier: 'goodparts_pro:annual', expirationDate: '2026-06-14T10:00:00Z' }),
    ).toEqual({ subtitle: 'Annual · Renews Jun 14', badge: 'Active' });
  });
});
