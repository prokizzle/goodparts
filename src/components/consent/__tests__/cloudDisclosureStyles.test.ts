import { Platform } from 'react-native';
import { Spacing } from '../../../design-tokens/spacing';
import { displayUrl, sheetInsetPadding } from '../cloudDisclosureStyles';

describe('displayUrl', () => {
  it('drops the scheme, the way the disclosure itself quotes the address', () => {
    expect(displayUrl('https://goodparts.ai/consumer-health-privacy')).toBe('goodparts.ai/consumer-health-privacy');
    expect(displayUrl('http://example.test/a')).toBe('example.test/a');
  });
});

describe('sheetInsetPadding', () => {
  afterEach(() => jest.restoreAllMocks());

  // goodparts-acg: an iOS page sheet starts below the status bar, so only the bottom inset applies.
  it('adds only the bottom safe area on iOS, where the sheet starts below the status bar', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(sheetInsetPadding({ top: 47, bottom: 34 })).toEqual({
      paddingTop: Spacing.xxl,
      paddingBottom: Spacing.xxl + 34,
    });
  });

  it('adds the safe area at both ends on Android, where the sheet is full screen', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(sheetInsetPadding({ top: 47, bottom: 34 })).toEqual({
      paddingTop: Spacing.xxl + 47,
      paddingBottom: Spacing.xxl + 34,
    });
  });
});
