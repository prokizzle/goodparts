import { resolveRevenueCatApiKey } from '../resolveApiKey';

describe('resolveRevenueCatApiKey', () => {
  it('returns the iOS key when available', () => {
    expect(resolveRevenueCatApiKey({
      isDev: false, iosKey: 'rc_ios_key', androidKey: undefined, platform: 'ios',
    })).toBe('rc_ios_key');
  });

  it('returns the Android key when available on Android', () => {
    expect(resolveRevenueCatApiKey({
      isDev: false, iosKey: undefined, androidKey: 'rc_android_key', platform: 'android',
    })).toBe('rc_android_key');
  });

  it('prefers iOS key on iOS platform even if both are set', () => {
    expect(resolveRevenueCatApiKey({
      isDev: false, iosKey: 'rc_ios', androidKey: 'rc_android', platform: 'ios',
    })).toBe('rc_ios');
  });

  it('prefers Android key on Android platform even if both are set', () => {
    expect(resolveRevenueCatApiKey({
      isDev: false, iosKey: 'rc_ios', androidKey: 'rc_android', platform: 'android',
    })).toBe('rc_android');
  });

  it('falls back to test key when in dev with no env keys', () => {
    expect(resolveRevenueCatApiKey({
      isDev: true, iosKey: undefined, androidKey: undefined, platform: 'ios',
    })).toBe('test_lhYELtPyvOVbpLoWPXPxgBoHycm');
  });

  it('throws in production with no env keys', () => {
    expect(() =>
      resolveRevenueCatApiKey({
        isDev: false, iosKey: undefined, androidKey: undefined, platform: 'ios',
      }),
    ).toThrow('EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY must be set in production builds');
  });

  it('throws with Android-specific error message on Android platform', () => {
    expect(() =>
      resolveRevenueCatApiKey({
        isDev: false, iosKey: undefined, androidKey: undefined, platform: 'android',
      }),
    ).toThrow('EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY must be set in production builds');
  });

  it('defaults platform to ios when omitted', () => {
    expect(resolveRevenueCatApiKey({
      isDev: true, iosKey: undefined, androidKey: undefined,
    })).toBe('test_lhYELtPyvOVbpLoWPXPxgBoHycm');
  });
});
