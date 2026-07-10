// Loads the purchasable content for the paywall (offering packages + direct
// products) without ever throwing. Offerings can fail transiently — e.g. right
// after products are created in App Store Connect they take hours to become
// fetchable, and the SDK throws OfferingsManager configuration errors until
// then — so a failure here must degrade (retry + fallback UI), not poison the
// whole RevenueCat bootstrap.
import Purchases, { PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { PRODUCT_IDS } from './config';

export interface PaywallProductsResult {
  offerings: PurchasesPackage[] | null;
  products: PurchasesStoreProduct[] | null;
  /** First error encountered; null when both fetches succeeded. */
  error: string | null;
}

/** Backoff schedule for automatic re-fetches after a failed/empty load. */
export const PRODUCT_RETRY_DELAYS_MS = [5_000, 30_000, 120_000] as const;

/** Delay before retry number `attempt` (0-based), or null when out of retries. */
export function nextProductRetryDelay(attempt: number): number | null {
  return attempt >= 0 && attempt < PRODUCT_RETRY_DELAYS_MS.length
    ? PRODUCT_RETRY_DELAYS_MS[attempt]
    : null;
}

/** True when the result contains something the paywall can actually sell. */
export function hasPurchasableContent(result: PaywallProductsResult): boolean {
  if (result.offerings && result.offerings.length > 0) return true;
  return Boolean(result.products && result.products.length > 0);
}

/**
 * Fetch offerings and direct products independently — one failing must not
 * take the other down, since PaywallView can render from either.
 */
export async function loadPaywallProducts(): Promise<PaywallProductsResult> {
  let offerings: PurchasesPackage[] | null = null;
  let products: PurchasesStoreProduct[] | null = null;
  let error: string | null = null;

  try {
    const all = await Purchases.getOfferings();
    offerings = all.current ? all.current.availablePackages : null;
  } catch (e) {
    error = String(e);
  }

  try {
    products = await Purchases.getProducts([PRODUCT_IDS.annual, PRODUCT_IDS.monthly]);
  } catch (e) {
    error = error ?? String(e);
  }

  return { offerings, products, error };
}
