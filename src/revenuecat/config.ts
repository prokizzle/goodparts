import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL } from 'react-native-purchases';

const TEST_API_KEY = 'test_lhYELtPyvOVbpLoWPXPxgBoHycm';

function resolveApiKey(): string {
  const key = Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY,
    default: undefined,
  });

  if (key) return key;

  if (!__DEV__) {
    const envName =
      Platform.OS === 'ios'
        ? 'EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY'
        : Platform.OS === 'android'
          ? 'EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY'
          : `a RevenueCat API key for platform "${Platform.OS}"`;
    throw new Error(`${envName} must be set in production builds`);
  }

  return TEST_API_KEY;
}

const API_KEY = resolveApiKey();

export const ENTITLEMENT_ID = 'GoodParts Pro';

export const PRODUCT_IDS = {
  lifetime: 'com.feelingmindful.goodparts.lifetime',
  annual: 'com.feelingmindful.goodparts.annual',
  monthly: 'com.feelingmindful.goodparts.monthly',
} as const;

export function configureRevenueCat(): void {
  Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
  Purchases.configure({ apiKey: API_KEY });
}
