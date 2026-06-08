export function resolveRevenueCatApiKey(params: {
  isDev: boolean;
  iosKey: string | undefined;
  androidKey: string | undefined;
  /** Defaults to 'ios'. Inject 'android' for testing. */
  platform?: 'ios' | 'android';
}): string {
  const platform = params.platform ?? 'ios';

  const key = platform === 'ios' ? params.iosKey : params.androidKey;

  if (key) return key;

  if (params.isDev) return 'test_lhYELtPyvOVbpLoWPXPxgBoHycm';

  const envName = platform === 'ios'
    ? 'EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY'
    : 'EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY';
  throw new Error(`${envName} must be set in production builds`);
}
