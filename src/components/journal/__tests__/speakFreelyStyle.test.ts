import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { SPEAK_FREELY_HEIGHT, SPEAK_FREELY_ICON_SIZE, speakFreelyPillColors } from '../speakFreelyStyle';

// GOO-977: Speak freely is home's primary control, a solid primary pill. Its fill and ink per
// state are pure, so the coverage gate reaches every branch without a render.

describe('speakFreelyPillColors', () => {
  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ])('fills with primary and inks with textOnPrimary when enabled (%s)', (_mode, colors) => {
    expect(speakFreelyPillColors(colors, { disabled: false, pressed: false })).toEqual({
      fill: colors.primary,
      ink: colors.textOnPrimary,
    });
  });

  it('deepens the fill on press, the solid control’s press language', () => {
    expect(speakFreelyPillColors(Colors, { disabled: false, pressed: true })).toEqual({
      fill: Colors.primaryDeep,
      ink: Colors.textOnPrimary,
    });
  });

  // The prompt cards' disabled Record pill wears the same pair, so every start control on home
  // reads as off in one way.
  it.each([false, true])('drops to the hairline fill and muted ink when disabled (pressed %s)', (pressed) => {
    expect(speakFreelyPillColors(Colors, { disabled: true, pressed })).toEqual({
      fill: Colors.hairline,
      ink: Colors.textMuted,
    });
  });

  it('draws the pill 52pt tall with an 18pt glyph', () => {
    expect(SPEAK_FREELY_HEIGHT).toBe(52);
    expect(SPEAK_FREELY_ICON_SIZE).toBe(18);
  });
});
