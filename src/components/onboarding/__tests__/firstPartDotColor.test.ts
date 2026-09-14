import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { firstPartDotColor } from '../onboardingCopySelectors';
import { FIRST_PART_OPTIONS } from '../onboardingStepCopy';

describe('firstPartDotColor', () => {
  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('resolves each role through the %s theme', (_name, colors) => {
    expect(firstPartDotColor(colors, 'Manager')).toBe(colors.manager);
    expect(firstPartDotColor(colors, 'Firefighter')).toBe(colors.firefighter);
    expect(firstPartDotColor(colors, 'Exile')).toBe(colors.exile);
    expect(firstPartDotColor(colors, 'Protector')).toBe(colors.protector);
  });

  it('gives the role-less catch-all no dot', () => {
    expect(firstPartDotColor(Colors, '')).toBeUndefined();
  });

  it('covers every role the copy actually offers', () => {
    for (const opt of FIRST_PART_OPTIONS) {
      if (opt.role) expect(firstPartDotColor(ColorsDark, opt.role)).toBeDefined();
    }
  });
});
