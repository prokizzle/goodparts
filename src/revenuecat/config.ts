import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL, CustomerInfo } from 'react-native-purchases';
import { resolveRevenueCatApiKey } from './resolveApiKey';

export const ENTITLEMENT_ID = 'GoodParts Pro';

export const PRODUCT_IDS = {
  annual: 'com.feelingmindful.goodparts.annual',
  monthly: 'com.feelingmindful.goodparts.monthly',
} as const;

export function configureRevenueCat(): void {
  // Resolve the key HERE, not at module import: a missing production key throws,
  // and the provider calls this inside a try/catch (RevenueCatProvider), so a
  // misconfigured build degrades to the provider's error state instead of crashing
  // the whole app at boot (white screen) before any error boundary can catch it.
  const apiKey = resolveRevenueCatApiKey({
    isDev: __DEV__,
    iosKey: process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY,
    androidKey: process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY,
    platform: Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : undefined,
  });
  Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
  Purchases.configure({ apiKey });
}

/**
 * Aliases the current RevenueCat customer to the Firebase uid so that
 * `app_user_id` on webhook events equals our user id — the join key the backend
 * uses to write subscription status. Must run after configureRevenueCat().
 */
export async function identifyRevenueCatUser(uid: string): Promise<CustomerInfo> {
  const { customerInfo } = await Purchases.logIn(uid);
  return customerInfo;
}
