import { clampProgress } from '../progressFillMotion';

describe('clampProgress', () => {
  it('keeps a fraction inside 0..1', () => {
    expect(clampProgress(0.42)).toBe(0.42);
    expect(clampProgress(-0.2)).toBe(0);
    expect(clampProgress(1.7)).toBe(1);
  });

  it('reads a missing or broken fraction as empty, never as a full bar', () => {
    expect(clampProgress(Number.NaN)).toBe(0);
    expect(clampProgress(Number.POSITIVE_INFINITY)).toBe(0);
  });
});
