import { Platform } from 'react-native';
import Purchases, { LOG_LEVEL, CustomerInfo } from 'react-native-purchases';
import { resolveRevenueCatApiKey } from './resolveApiKey';

const API_KEY = resolveRevenueCatApiKey({
  isDev: __DEV__,
  iosKey: process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY,
  androidKey: process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY,
  platform: Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : undefined,
});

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

/**
 * Aliases the current RevenueCat customer to the Firebase uid so that
 * `app_user_id` on webhook events equals our user id — the join key the backend
 * uses to write subscription status. Must run after configureRevenueCat().
 */
export async function identifyRevenueCatUser(uid: string): Promise<CustomerInfo> {
  const { customerInfo } = await Purchases.logIn(uid);
  return customerInfo;
}
