import { Spacing } from '../../../design-tokens/spacing';
import { displayUrl, sheetInsetPadding } from '../cloudDisclosureStyles';

describe('displayUrl', () => {
  it('drops the scheme, the way the disclosure itself quotes the address', () => {
    expect(displayUrl('https://goodparts.ai/consumer-health-privacy')).toBe('goodparts.ai/consumer-health-privacy');
    expect(displayUrl('http://example.test/a')).toBe('example.test/a');
  });
});

describe('sheetInsetPadding', () => {
  it('adds the safe area to the sheet padding at both ends', () => {
    expect(sheetInsetPadding({ top: 47, bottom: 34 })).toEqual({
      paddingTop: Spacing.xxl + 47,
      paddingBottom: Spacing.xxl + 34,
    });
  });
});
