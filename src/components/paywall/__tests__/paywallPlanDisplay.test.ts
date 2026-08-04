import {
  planRank,
  sortPlansForDisplay,
  isRecommendedPlan,
  formatPlanPrice,
  formatPlanPriceDetail,
} from '../paywallPlanDisplay';

describe('planRank / sortPlansForDisplay', () => {
  /**
   * Order arrived as whatever the RevenueCat offering happened to be configured
   * as, and the degraded path (getProducts) returns its own arbitrary order.
   * The sheet's hierarchy cannot depend on remote configuration nobody has
   * deliberately set.
   */
  it('puts annual first, then monthly, then lifetime', () => {
    expect(planRank('ANNUAL')).toBeLessThan(planRank('MONTHLY'));
    expect(planRank('MONTHLY')).toBeLessThan(planRank('LIFETIME'));
  });

  it('sorts a shuffled set into the display order', () => {
    const shuffled = [{ id: 'LIFETIME' }, { id: 'MONTHLY' }, { id: 'ANNUAL' }];

    expect(sortPlansForDisplay(shuffled, (p) => p.id).map((p) => p.id)).toEqual([
      'ANNUAL',
      'MONTHLY',
      'LIFETIME',
    ]);
  });

  it('sorts by product identifier too, since the degraded path has no packageType', () => {
    const byId = [
      { id: 'com.feelingmindful.goodparts.monthly' },
      { id: 'com.feelingmindful.goodparts.annual' },
    ];

    expect(sortPlansForDisplay(byId, (p) => p.id).map((p) => p.id)).toEqual([
      'com.feelingmindful.goodparts.annual',
      'com.feelingmindful.goodparts.monthly',
    ]);
  });

  /**
   * The lookup tables are indexed by strings that originate at the store, so a
   * plain object literal would resolve inherited Object.prototype members —
   * RANK['constructor'] is a function, and `?? UNKNOWN_RANK` does not catch it
   * because ?? only guards null and undefined. A function rank makes every
   * comparison NaN, which silently leaves the order untouched and costs annual
   * the first position this module exists to give it.
   */
  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'])(
    'treats the inherited object key %s as an unknown plan',
    (key) => {
      expect(typeof planRank(key)).toBe('number');
      expect(planRank(key)).toBe(planRank('mystery'));
      expect(sortPlansForDisplay([{ id: key }, { id: 'ANNUAL' }], (p) => p.id).map((p) => p.id)).toEqual([
        'ANNUAL',
        key,
      ]);
    },
  );

  it('returns an empty array unchanged', () => {
    expect(sortPlansForDisplay([], (p: { id: string }) => p.id)).toEqual([]);
  });

  it('keeps unknown plans last and in their original order rather than dropping them', () => {
    const withUnknown = [{ id: 'mystery' }, { id: 'other' }, { id: 'ANNUAL' }];

    expect(sortPlansForDisplay(withUnknown, (p) => p.id).map((p) => p.id)).toEqual([
      'ANNUAL',
      'mystery',
      'other',
    ]);
  });
});

describe('isRecommendedPlan', () => {
  /**
   * Exactly one plan may be recommended. Three buttons in colors.primary means
   * there is no primary button, which leaves the reader to evaluate three prices
   * with no default seconds after being blocked from saying something.
   */
  it('recommends annual and nothing else', () => {
    expect(isRecommendedPlan('ANNUAL')).toBe(true);
    expect(isRecommendedPlan('com.feelingmindful.goodparts.annual')).toBe(true);
    expect(isRecommendedPlan('MONTHLY')).toBe(false);
    expect(isRecommendedPlan('LIFETIME')).toBe(false);
    expect(isRecommendedPlan('mystery')).toBe(false);
  });
});

describe('formatPlanPrice', () => {
  it('names the billing period, so annual does not read as simply the expensive one', () => {
    expect(formatPlanPrice('$34.99', 'ANNUAL', 'P1Y')).toBe('$34.99 a year');
    expect(formatPlanPrice('$4.99', 'MONTHLY', 'P1M')).toBe('$4.99 a month');
  });

  /**
   * "once" is derived from the plan being lifetime, NOT from a null period. A
   * subscription whose subscriptionPeriod the SDK failed to populate would
   * otherwise render as a one-time purchase — a false billing claim, and the
   * kind App Review rejects.
   */
  it('says "once" for lifetime, and only for lifetime', () => {
    expect(formatPlanPrice('$99.99', 'LIFETIME', null)).toBe('$99.99 once');
    expect(formatPlanPrice('$99.99', 'com.feelingmindful.goodparts.lifetime', null)).toBe(
      '$99.99 once',
    );
  });

  it('falls back to the bare price rather than guessing when the period is missing', () => {
    expect(formatPlanPrice('$4.99', 'MONTHLY', null)).toBe('$4.99');
    expect(formatPlanPrice('$4.99', 'mystery', null)).toBe('$4.99');
  });

  it('handles the other periods the store can return', () => {
    expect(formatPlanPrice('$12.99', 'x', 'P6M')).toBe('$12.99 every 6 months');
    expect(formatPlanPrice('$2.99', 'x', 'P3M')).toBe('$2.99 every 3 months');
    expect(formatPlanPrice('$1.99', 'x', 'P1W')).toBe('$1.99 a week');
    expect(formatPlanPrice('$1.99', 'x', 'P2Y')).toBe('$1.99');
  });

  // Same inherited-key hazard as planRank: a plain object would render
  // "$4.99 function Object() { [native code] }" onto the card.
  it.each(['constructor', 'toString', '__proto__'])(
    'ignores the inherited object key %s as a period',
    (period) => {
      expect(formatPlanPrice('$4.99', 'MONTHLY', period)).toBe('$4.99');
    },
  );
});

describe('formatPlanPriceDetail', () => {
  /**
   * The comparison that makes annual legible. pricePerMonthString is formatted
   * by the SDK in the storefront's own currency — never hand-compute it, since
   * dividing a price string breaks on any non-USD storefront.
   */
  it('shows the per-month equivalence for annual', () => {
    expect(formatPlanPriceDetail('ANNUAL', '$2.92')).toBe('About $2.92 a month');
  });

  it('shows nothing for monthly, where a per-month line would restate the price', () => {
    expect(formatPlanPriceDetail('MONTHLY', '$4.99')).toBeNull();
  });

  it('shows nothing for lifetime, which the SDK reports as null anyway', () => {
    expect(formatPlanPriceDetail('LIFETIME', null)).toBeNull();
  });

  it('shows nothing when the store did not supply a per-month price', () => {
    expect(formatPlanPriceDetail('ANNUAL', null)).toBeNull();
  });
});
