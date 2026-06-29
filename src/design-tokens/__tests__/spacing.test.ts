import { Spacing, Radius, HitTarget, Shadow } from '../spacing';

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
  it('is the 44pt minimum touch target', () => {
    expect(HitTarget).toBe(44);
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
