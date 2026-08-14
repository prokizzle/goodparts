import { StyleSheet } from 'react-native';

import { Colors, ColorsDark, type ThemeColors } from '../../../design-tokens/colors';
import { Shadow } from '../../../design-tokens/spacing';
import { pressableSurfaceStyle, restingSurfaceStyle } from '../pressableSurfaceStyle';

// GOO-440 guard: the card's pressed state must resolve to the surfacePressed
// fill — the token whose visibility (>= 1 L* from the resting card, both
// palettes) is pinned in design-tokens/__tests__/colors.test.ts. Between the
// two, an invisible press cannot come back: this test breaks if the style
// stops using the token, the colors test breaks if the token stops rendering.
// Pure-function test on purpose: the repo keeps style introspection out of
// RTL render tests (context/decisions/011-testing-strategy.md), and
// react-test-renderer is banned from src/ since GOO-393.

const fill = (style: unknown): unknown =>
  (StyleSheet.flatten(style as never) as { backgroundColor?: unknown }).backgroundColor;

describe.each([
  ['light', Colors],
  ['dark', ColorsDark],
] as ReadonlyArray<readonly [string, ThemeColors]>)(
  'pressableSurfaceStyle — %s (GOO-440)',
  (_name, palette) => {
    it('rests on surfaceCard, presses to surfacePressed', () => {
      const styleFn = pressableSurfaceStyle(palette, undefined, true);
      expect(fill(styleFn({ pressed: false }))).toBe(palette.surfaceCard);
      expect(fill(styleFn({ pressed: true }))).toBe(palette.surfacePressed);
    });

    it('the pressed fill wins over a caller backgroundColor override', () => {
      const styleFn = pressableSurfaceStyle(palette, { backgroundColor: '#123456' }, true);
      expect(fill(styleFn({ pressed: false }))).toBe('#123456');
      expect(fill(styleFn({ pressed: true }))).toBe(palette.surfacePressed);
    });
  },
);

describe('restingSurfaceStyle', () => {
  it('carries the elevation shadow only when elevated', () => {
    const elevated = StyleSheet.flatten(restingSurfaceStyle(Colors, undefined, true) as never);
    const flat = StyleSheet.flatten(restingSurfaceStyle(Colors, undefined, false) as never);
    expect(elevated).toMatchObject(Shadow.cardWarm);
    expect(Object.keys(flat)).not.toContain('shadowColor');
  });
});
