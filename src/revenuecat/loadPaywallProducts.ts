// Loads the purchasable content for the paywall (offering packages + direct
// products) without ever throwing. Offerings can fail transiently — e.g. right
// after products are created in App Store Connect they take hours to become
// fetchable, and the SDK throws OfferingsManager configuration errors until
// then — so a failure here must degrade (retry + fallback UI), not poison the
// whole RevenueCat bootstrap.
import { Platform } from 'react-native';
import Purchases, { PurchasesPackage, PurchasesStoreProduct } from 'react-native-purchases';
import { describeRevenueCatError, RevenueCatErrorDetails } from './errors';
import { paywallProductIds } from './productIds';

/** The product identifiers fetched directly, alongside the offering: this platform's store's. */
export const PAYWALL_PRODUCT_IDS: readonly string[] = paywallProductIds(Platform.OS);

/**
 * How one fetch ended. `null`: it resolved with nothing (no current offering, or no
 * list at all). `empty`: it resolved with a zero-length list. `threw`: it rejected,
 * and `error` says why.
 */
export type ProductSideStatus = 'ok' | 'null' | 'empty' | 'threw';

export interface ProductSideOutcome {
  status: ProductSideStatus;
  error: RevenueCatErrorDetails | null;
}

/**
 * What each fetch did, kept apart. GOO-513: the old `error: String(e)` kept only
 * the first rejection's text, so "offerings threw a ConfigurationError while
 * products came back empty" and "the network was down" were indistinguishable.
 */
export interface ProductLoadFailure {
  offerings: ProductSideOutcome;
  products: ProductSideOutcome;
  /** The current offering's identifier; null when there was none or getOfferings threw. */
  currentOfferingId: string | null;
  /** How many offerings the project returned; null when getOfferings threw. */
  offeringCount: number | null;
}

export interface PaywallProductsResult {
  offerings: PurchasesPackage[] | null;
  products: PurchasesStoreProduct[] | null;
  /** Null only when both fetches returned a non-empty list. */
  failure: ProductLoadFailure | null;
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

function listStatus(list: readonly unknown[] | null): ProductSideStatus {
  if (!list) return 'null';
  return list.length === 0 ? 'empty' : 'ok';
}

function threw(e: unknown): ProductSideOutcome {
  return { status: 'threw', error: describeRevenueCatError(e) };
}

interface OfferingsFetch {
  packages: PurchasesPackage[] | null;
  outcome: ProductSideOutcome;
  currentOfferingId: string | null;
  offeringCount: number | null;
}

async function fetchOfferings(): Promise<OfferingsFetch> {
  try {
    const all = await Purchases.getOfferings();
    const packages = all.current ? all.current.availablePackages : null;
    return {
      packages,
      outcome: { status: listStatus(packages), error: null },
      currentOfferingId: all.current?.identifier ?? null,
      offeringCount: Object.keys(all.all ?? {}).length,
    };
  } catch (e) {
    return { packages: null, outcome: threw(e), currentOfferingId: null, offeringCount: null };
  }
}

async function fetchProducts(): Promise<{ products: PurchasesStoreProduct[] | null; outcome: ProductSideOutcome }> {
  try {
    const products = (await Purchases.getProducts([...PAYWALL_PRODUCT_IDS])) ?? null;
    return { products, outcome: { status: listStatus(products), error: null } };
  } catch (e) {
    return { products: null, outcome: threw(e) };
  }
}

/**
 * Fetch offerings and direct products independently — one failing must not
 * take the other down, since PaywallView can render from either.
 */
export async function loadPaywallProducts(): Promise<PaywallProductsResult> {
  const offerings = await fetchOfferings();
  const products = await fetchProducts();
  const bothLoaded = offerings.outcome.status === 'ok' && products.outcome.status === 'ok';

  return {
    offerings: offerings.packages,
    products: products.products,
    failure: bothLoaded
      ? null
      : {
          offerings: offerings.outcome,
          products: products.outcome,
          currentOfferingId: offerings.currentOfferingId,
          offeringCount: offerings.offeringCount,
        },
  };
}
