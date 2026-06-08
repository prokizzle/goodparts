import {
  MAX_DOTS,
  dotCount,
  dotPosition,
  dotHalfCycleMs,
} from '../constellationUtils';

describe('MAX_DOTS', () => {
  it('is 5', () => {
    expect(MAX_DOTS).toBe(5);
  });
});

describe('dotCount', () => {
  it('returns the count when below max', () => {
    expect(dotCount(3)).toBe(3);
    expect(dotCount(1)).toBe(1);
  });

  it('caps at MAX_DOTS', () => {
    expect(dotCount(5)).toBe(5);
    expect(dotCount(10)).toBe(5);
  });

  it('returns 0 for zero', () => {
    expect(dotCount(0)).toBe(0);
  });
});

describe('dotPosition', () => {
  it('places a single dot at the center', () => {
    const pos = dotPosition(0, 1, 56);
    expect(pos.x).toBeCloseTo(23); // 56/2 - 5
    expect(pos.y).toBeCloseTo(23);
  });

  it('positions dots around the orbit', () => {
    const p0 = dotPosition(0, 3, 60);
    const p1 = dotPosition(1, 3, 60);
    const p2 = dotPosition(2, 3, 60);
    // All positions should be different
    expect(p0).not.toEqual(p1);
    expect(p1).not.toEqual(p2);
  });

  it('returns finite coordinates', () => {
    const pos = dotPosition(4, 5, 100);
    expect(Number.isFinite(pos.x)).toBe(true);
    expect(Number.isFinite(pos.y)).toBe(true);
  });
});

describe('dotHalfCycleMs', () => {
  it('increases with index by the stagger amount', () => {
    const h0 = dotHalfCycleMs(0);
    const h1 = dotHalfCycleMs(1);
    expect(h1 - h0).toBe(400);
  });
});
