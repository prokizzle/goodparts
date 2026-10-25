import { PART_ARC_DENSITY, isPartArcEligible } from '../partDensityGate';

const ready = { appearances: 8, stanceAppearances: 5, monthsSpanned: 3 };

describe('PART_ARC_DENSITY', () => {
  it('pins the thresholds shared with GOO-433', () => {
    expect(PART_ARC_DENSITY).toEqual({ minStanceAppearances: 5, minMonthsSpanned: 3 });
  });
});

describe('isPartArcEligible', () => {
  it('admits a part exactly at both thresholds', () => {
    expect(isPartArcEligible(ready)).toBe(true);
  });

  it('admits a part well past both thresholds', () => {
    expect(isPartArcEligible({ appearances: 40, stanceAppearances: 30, monthsSpanned: 9 })).toBe(true);
  });

  it('hides a part one stance short', () => {
    expect(isPartArcEligible({ ...ready, stanceAppearances: 4 })).toBe(false);
  });

  it('hides a part one month short', () => {
    expect(isPartArcEligible({ ...ready, monthsSpanned: 2 })).toBe(false);
  });

  it('does not count appearances without a stance', () => {
    // Plenty of history from before the stance column, but nothing to read movement from.
    expect(isPartArcEligible({ appearances: 15, stanceAppearances: 0, monthsSpanned: 6 })).toBe(false);
  });

  it('hides a part with no history at all', () => {
    expect(isPartArcEligible({ appearances: 0, stanceAppearances: 0, monthsSpanned: 0 })).toBe(false);
  });

  it('hides a part whose stance count exceeds its appearances', () => {
    expect(isPartArcEligible({ appearances: 4, stanceAppearances: 5, monthsSpanned: 3 })).toBe(false);
  });

  it('hides a part whose month count exceeds its appearances', () => {
    expect(isPartArcEligible({ appearances: 5, stanceAppearances: 5, monthsSpanned: 6 })).toBe(false);
  });

  it.each([
    ['negative appearances', { ...ready, appearances: -1 }],
    ['fractional stances', { ...ready, stanceAppearances: 5.5 }],
    ['NaN months', { ...ready, monthsSpanned: Number.NaN }],
    ['infinite months', { ...ready, monthsSpanned: Number.POSITIVE_INFINITY }],
  ])('hides a part with %s', (_label, density) => {
    expect(isPartArcEligible(density)).toBe(false);
  });
});
