import { Platform } from 'react-native';
import { Spacing, Radius, HitTarget, minHitTarget, Shadow, hitSlopToReach } from '../spacing';

describe('Spacing', () => {
  it('matches the design-system scale', () => {
    expect(Spacing.xs).toBe(4);
    expect(Spacing.sm).toBe(8);
    expect(Spacing.md).toBe(12);
    expect(Spacing.lg).toBe(16);
    expect(Spacing.xl).toBe(20);
    expect(Spacing.xxl).toBe(24);
    expect(Spacing.xxxl).toBe(32);
    expect(Spacing.cardPadding).toBe(16);
    expect(Spacing.screenHorizontal).toBe(20);
    expect(Spacing.section).toBe(24);
  });
});

describe('Radius', () => {
  it('matches the design-system radii', () => {
    expect(Radius.sm).toBe(8);
    expect(Radius.md).toBe(12);
    expect(Radius.lg).toBe(14);
    expect(Radius.pill).toBe(999);
    expect(Radius.full).toBe(9999);
  });
});

describe('HitTarget', () => {
  it('is the platform minimum touch target', () => {
    expect(HitTarget).toBe(minHitTarget(Platform.OS));
  });
});

describe('hitSlopToReach (GOO-439)', () => {
  it('splits the deficit to HitTarget symmetrically per axis', () => {
    // 18x18 modal close: deficit 26 each axis -> 13 per side.
    expect(hitSlopToReach(18, 18)).toEqual({ top: 13, bottom: 13, left: 13, right: 13 });
  });

  it('rounds an odd deficit up so the reach NEVER lands below 44', () => {
    // 33-tall strip: deficit 11 -> ceil(5.5) = 6 per side -> 45, not 43.
    expect(hitSlopToReach(150, 33)).toEqual({ top: 6, bottom: 6, left: 0, right: 0 });
  });

  it('an axis already at or past HitTarget gets zero slop, never negative', () => {
    expect(hitSlopToReach(44, 44)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
    expect(hitSlopToReach(146, 60)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });

  it('axes are independent — a wide-but-short link slops vertically only', () => {
    expect(hitSlopToReach(155, 28)).toEqual({ top: 8, bottom: 8, left: 0, right: 0 });
  });

  it('guarantee: visual + slop reaches at least HitTarget on both axes', () => {
    for (const [w, h] of [
      [16, 16],
      [18, 18],
      [28, 28],
      [30, 17],
      [40, 40],
      [54, 36],
      [64, 26],
      [80, 16],
      [1, 1],
    ]) {
      const slop = hitSlopToReach(w, h);
      expect(w + slop.left + slop.right).toBeGreaterThanOrEqual(HitTarget);
      expect(h + slop.top + slop.bottom).toBeGreaterThanOrEqual(HitTarget);
    }
  });
});

describe('Shadow', () => {
  it('exposes RN shadow presets for each --shadow-* token', () => {
    expect(Shadow.card.shadowRadius).toBe(6);
    expect(Shadow.card.elevation).toBe(3);
    expect(Shadow.cardWarm.shadowColor).toBe('#2e3b2a');
    expect(Shadow.cardSubtle.shadowOpacity).toBe(0.04);
    expect(Shadow.toast.elevation).toBe(6);
    expect(Shadow.hero.shadowOpacity).toBe(0.4);
  });
});

// GOO-502: Material and the Play pre-launch accessibility scanner expect 48 dp
// touch targets; iOS HIG stays at 44 pt.
describe('minHitTarget (GOO-502)', () => {
  it('is 48 on Android and 44 everywhere else', () => {
    expect(minHitTarget('android')).toBe(48);
    expect(minHitTarget('ios')).toBe(44);
    expect(minHitTarget('web')).toBe(44);
  });

  it('feeds the HitTarget constant for the running platform', () => {
    // jest-expo runs as iOS by default; the constant must resolve through the
    // same helper rather than hardcoding either number.
    expect(HitTarget).toBe(minHitTarget(Platform.OS));
  });
});
