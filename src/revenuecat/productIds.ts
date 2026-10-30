/**
 * The store product ids the paywall sells, per store. Free of the purchases SDK and of React
 * Native, so the analytics schema can name them too.
 *
 * goodparts-9yw: the direct-products fallback used the App Store ids on Android, which Play never
 * has. Play sells one subscription, `goodparts_pro`, with a base plan per period, and RevenueCat
 * names each `<subscription id>:<base plan id>`, as the GoodParts (Android) app registers them.
 */
export interface StoreProductIds {
  readonly annual: string;
  readonly monthly: string;
}

export const IOS_PRODUCT_IDS = {
  annual: 'com.feelingmindful.goodparts.annual',
  monthly: 'com.feelingmindful.goodparts.monthly',
} as const satisfies StoreProductIds;

export const ANDROID_PRODUCT_IDS = {
  annual: 'goodparts_pro:annual',
  monthly: 'goodparts_pro:monthly',
} as const satisfies StoreProductIds;

/** The ids of the store this platform buys from; the App Store's on any platform but Android. */
export function productIdsFor(os: string): StoreProductIds {
  return os === 'android' ? ANDROID_PRODUCT_IDS : IOS_PRODUCT_IDS;
}

/** The product identifiers a platform's store is asked for directly, annual first. */
export function paywallProductIds(os: string): readonly string[] {
  const ids = productIdsFor(os);
  return [ids.annual, ids.monthly];
}
