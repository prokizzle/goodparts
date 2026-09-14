import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { makeTypography } from '../../../design-tokens/typography';
import { Radius, Shadow, Spacing } from '../../../design-tokens/spacing';
import {
  makeOnboardingStyles,
  ONBOARDING_BOTTOM_CLEARANCE,
  ONBOARDING_CTA_HEIGHT,
  ONBOARDING_RADIO_SIZE,
} from '../onboardingStyles';

describe('makeOnboardingStyles', () => {
  it('builds the CTA from tokens: Shadow.card, no hand-made boxShadow', () => {
    const s = makeOnboardingStyles(Colors, makeTypography(Colors));
    expect(s.cta).toMatchObject({
      ...Shadow.card,
      height: ONBOARDING_CTA_HEIGHT,
      borderRadius: Radius.xl,
      marginTop: Spacing.xxxl,
      backgroundColor: Colors.primary,
    });
    expect(s.cta).not.toHaveProperty('boxShadow');
    expect(s.ctaText.color).toBe(Colors.textOnPrimary);
  });

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('resolves theme roles in %s', (_name, colors) => {
    const s = makeOnboardingStyles(colors, makeTypography(colors));
    expect(s.radio.borderColor).toBe(colors.hairlineStrong);
    expect(s.radio.borderRadius).toBe(ONBOARDING_RADIO_SIZE / 2);
    expect(s.accentMark.color).toBe(colors.primary);
    expect(s.cardSelected.borderColor).toBe(colors.primary);
    expect(s.card.borderColor).toBe(colors.hairline);
    expect(s.subCopy.color).toBe(colors.textSecondary);
  });

  it('keeps the scroll clearance and spacing on the token scale', () => {
    const s = makeOnboardingStyles(Colors, makeTypography(Colors));
    expect(s.screen).toEqual({ padding: Spacing.xxxl, paddingBottom: ONBOARDING_BOTTOM_CLEARANCE });
    expect(s.list).toEqual({ marginTop: Spacing.xxl, gap: Spacing.md });
  });
});
