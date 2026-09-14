/**
 * The Sentry capture for a paywall catalog that is still empty after every retry,
 * and the user-facing reason derived from the same classification (GOO-513).
 *
 * GOODPARTS-IOS-19 grouped every exhausted load under one message carrying only
 * `extra.error: String(e)`. A catalog App Store Connect had never been sent for
 * review, a network outage, and Android events all read as one issue. (Android
 * reports into the iOS project because both binaries share one DSN: GOO-498 added
 * the per-platform switch, but EXPO_PUBLIC_SENTRY_DSN_ANDROID is not yet set in
 * EAS production.) The fingerprint here splits them by
 * cause, and the tags carry the SDK's own codes so the next occurrence can be read
 * without a device in hand.
 *
 * Pure apart from `readStorefrontCountry`, which is handed the SDK object.
 */
import { describeRevenueCatError, isBillingNotAllowedError, isRevenueCatConfigurationError } from './errors';
import type { RevenueCatErrorDetails, RevenueCatUnderlyingError } from './errors';
import type { ProductLoadFailure } from './loadPaywallProducts';

export const PRODUCT_LOAD_REPORT_MESSAGE = 'RevenueCat offerings unavailable after retries';

/** Longest the report waits on `getStorefront` before sending without it. */
export const STOREFRONT_TIMEOUT_MS = 3_000;

/**
 * The PURCHASES_ERROR_CODE values this module branches on. Copied rather than
 * imported so the module stays clear of react-native-purchases' native bindings;
 * productLoadReport.test.ts pins them to the SDK's enum.
 */
export const RC_ERROR_CODES = {
  STORE_PROBLEM: '2',
  PURCHASE_NOT_ALLOWED: '3',
  NETWORK: '10',
  CONFIGURATION: '23',
  PRODUCT_REQUEST_TIMED_OUT: '32',
  OFFLINE_CONNECTION: '35',
} as const;

/** Where a wrapped URL-loading failure comes from; it means the device could not reach the network. */
const URL_ERROR_DOMAIN = 'NSURLErrorDomain';

/**
 * `store` covers STORE_PROBLEM and PURCHASE_NOT_ALLOWED (billing not allowed on this
 * device). `empty` means nothing threw but neither side had anything to sell.
 */
export type ProductLoadCategory = 'configuration' | 'store' | 'network' | 'empty' | 'unknown';

/** What the paywall tells the user. Only `network` earns connection advice. */
export type ProductsUnavailableReason = 'network' | 'store' | 'unknown';

/** Which fetch or fetches threw; `none` when both merely came back empty. */
export type FailureSide = 'offerings' | 'products' | 'both' | 'none';

type ErrorCategory = Exclude<ProductLoadCategory, 'empty'>;

/** Most decisive first: a misconfigured store explains a network blip, not the reverse. */
const CATEGORY_PRIORITY: readonly ErrorCategory[] = ['configuration', 'store', 'network', 'unknown'];

/** "CONFIGURATION_ERROR" and "ConfigurationError" both become "CONFIGURATIONERROR". */
function normalizedReadableCode(readableErrorCode: string | null): string {
  return (readableErrorCode ?? '').replace(/[^a-z]/gi, '').toUpperCase();
}

/** The fields categorisation reads, shared by a top-level error and the one it wraps. */
interface ErrorSignals {
  code: string | null;
  readableErrorCode: string | null;
  message: string | null;
}

function categorizeSignals({ code, readableErrorCode, message }: ErrorSignals): ErrorCategory {
  const readable = normalizedReadableCode(readableErrorCode);
  if (
    code === RC_ERROR_CODES.CONFIGURATION ||
    readable.startsWith('CONFIGURATION') ||
    isRevenueCatConfigurationError(message)
  ) {
    return 'configuration';
  }
  if (
    code === RC_ERROR_CODES.STORE_PROBLEM ||
    code === RC_ERROR_CODES.PURCHASE_NOT_ALLOWED ||
    readable.startsWith('STOREPROBLEM') ||
    readable.startsWith('PURCHASENOTALLOWED') ||
    isBillingNotAllowedError(message)
  ) {
    return 'store';
  }
  if (
    code === RC_ERROR_CODES.NETWORK ||
    code === RC_ERROR_CODES.OFFLINE_CONNECTION ||
    code === RC_ERROR_CODES.PRODUCT_REQUEST_TIMED_OUT ||
    readable.startsWith('NETWORK') ||
    readable.startsWith('OFFLINECONNECTION') ||
    readable.startsWith('PRODUCTREQUESTTIMEDOUT')
  ) {
    return 'network';
  }
  return 'unknown';
}

function categorizeUnderlying(underlying: RevenueCatUnderlyingError): ErrorCategory {
  if (underlying.domain === URL_ERROR_DOMAIN) return 'network';
  return categorizeSignals(underlying);
}

/**
 * purchases-ios wraps every product-fetch failure except a timeout in a ConfigurationError
 * (OfferingsManager.createErrorForEmptyResult): a StoreKit network error or store problem
 * arrives as code 23 with the real cause nested underneath. A ConfigurationError with no
 * recognisable cause is a genuinely empty catalog, which is what GOO-574 looks like.
 */
function categorizeError(details: RevenueCatErrorDetails): ErrorCategory {
  const category = categorizeSignals(details);
  if (category !== 'configuration' || !details.underlying) return category;
  const cause = categorizeUnderlying(details.underlying);
  return cause === 'network' || cause === 'store' ? cause : category;
}

interface Classification {
  category: ProductLoadCategory;
  /** The error that decided the category; null when nothing threw. */
  primary: RevenueCatErrorDetails | null;
}

function classify(failure: ProductLoadFailure | null): Classification {
  if (!failure) return { category: 'unknown', primary: null };
  const errors = [failure.offerings.error, failure.products.error].filter(
    (error): error is RevenueCatErrorDetails => error !== null,
  );
  if (errors.length === 0) return { category: 'empty', primary: null };

  const rank = (category: ErrorCategory) => CATEGORY_PRIORITY.indexOf(category);
  const decisive = errors
    .map((error) => ({ error, category: categorizeError(error) }))
    .reduce((best, next) => (rank(next.category) < rank(best.category) ? next : best));
  return { category: decisive.category, primary: decisive.error };
}

export function classifyProductLoadFailure(failure: ProductLoadFailure | null): ProductLoadCategory {
  return classify(failure).category;
}

/**
 * Configuration errors, store problems and an empty catalog all mean the same thing
 * to the user: this store has nothing to sell them right now.
 */
export function productsUnavailableReason(failure: ProductLoadFailure | null): ProductsUnavailableReason {
  const category = classifyProductLoadFailure(failure);
  if (category === 'network') return 'network';
  return category === 'unknown' ? 'unknown' : 'store';
}

export function failureSide(failure: ProductLoadFailure | null): FailureSide {
  const offeringsThrew = failure?.offerings.status === 'threw';
  const productsThrew = failure?.products.status === 'threw';
  if (offeringsThrew && productsThrew) return 'both';
  if (offeringsThrew) return 'offerings';
  return productsThrew ? 'products' : 'none';
}

export interface StorefrontReading {
  country: string | null;
  /** Why no country was read, when the read failed; null when the SDK simply had none. */
  error: string | null;
}

export interface StorefrontSource {
  getStorefront?: () => Promise<{ countryCode?: string } | null>;
}

/**
 * The store account's country, for the report only. Never throws and never hangs:
 * `getStorefront` rejects when the SDK is not configured, may be missing from a
 * given SDK build, and is a native round-trip that must not hold the report back.
 */
export async function readStorefrontCountry(source: StorefrontSource): Promise<StorefrontReading> {
  if (typeof source.getStorefront !== 'function') {
    return { country: null, error: 'getStorefront unavailable' };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`getStorefront timed out after ${STOREFRONT_TIMEOUT_MS}ms`)),
      STOREFRONT_TIMEOUT_MS,
    );
  });
  try {
    const storefront = await Promise.race([source.getStorefront(), timeout]);
    const country = storefront?.countryCode;
    return { country: country ? country : null, error: null };
  } catch (e) {
    return { country: null, error: describeRevenueCatError(e).message ?? String(e) };
  } finally {
    clearTimeout(timer);
  }
}

export interface ProductLoadReportInput {
  failure: ProductLoadFailure | null;
  /** Load attempts made in the cycle, the first one included. */
  attempts: number;
  productIds: readonly string[];
  storefront: StorefrontReading;
}

export interface ProductLoadReport {
  message: string;
  context: {
    level: 'warning';
    tags: Record<string, string>;
    extra: Record<string, unknown>;
    fingerprint: string[];
  };
}

export function buildProductLoadReport({
  failure,
  attempts,
  productIds,
  storefront,
}: ProductLoadReportInput): ProductLoadReport {
  const { category, primary } = classify(failure);
  return {
    message: PRODUCT_LOAD_REPORT_MESSAGE,
    context: {
      level: 'warning',
      tags: {
        module: 'revenuecat',
        phase: 'bootstrap',
        operation: 'load_products',
        flow: 'revenuecat',
        rc_error_code: primary?.code ?? 'none',
        readable_error_code: primary?.readableErrorCode ?? 'none',
        failure_side: failureSide(failure),
        failure_category: category,
        storefront: storefront.country ?? 'unavailable',
      },
      extra: {
        attempts,
        product_ids: [...productIds],
        current_offering_id: failure?.currentOfferingId ?? null,
        offering_count: failure?.offeringCount ?? null,
        offerings_status: failure?.offerings.status ?? null,
        products_status: failure?.products.status ?? null,
        offerings_error: failure?.offerings.error ?? null,
        products_error: failure?.products.error ?? null,
        storefront_error: storefront.error,
      },
      fingerprint: ['revenuecat-products-unavailable', category],
    },
  };
}
