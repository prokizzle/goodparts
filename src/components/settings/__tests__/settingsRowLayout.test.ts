import { ACCESSIBILITY_FONT_SCALE, stacksRowValue } from '../settingsRowLayout';

describe('stacksRowValue (goodparts-v7i)', () => {
  it('keeps the value beside the title up to the largest standard size', () => {
    expect(stacksRowValue(1)).toBe(false);
    // iOS xxxLarge: body 23pt over 17pt.
    expect(stacksRowValue(23 / 17)).toBe(false);
  });

  it('stacks the value under the title from the first accessibility size', () => {
    // iOS AX1: body 28pt over 17pt. AX3 sits well above it.
    expect(stacksRowValue(28 / 17)).toBe(true);
    expect(stacksRowValue(ACCESSIBILITY_FONT_SCALE)).toBe(true);
  });

  it('keeps the side-by-side layout when the scale is unknown', () => {
    expect(stacksRowValue(Number.NaN)).toBe(false);
  });
});
