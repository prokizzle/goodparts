/**
 * The Sentry context for a purchase or restore that failed (GOO-735).
 *
 * GOODPARTS-IOS-1P reached Sentry as "There was a problem with the App Store." with
 * four static tags. That text is RevenueCat's generic message for STORE_PROBLEM; the
 * StoreKit error it wraps, which says why, was dropped, and so was the product being
 * bought. The tags here carry the SDK's codes and the wrapped error's domain and code,
 * named as in productLoadReport.ts so both reports search the same way; the wrapped
 * message and the product go in extras.
 *
 * Pure: the caller passes the rejection and what it was buying.
 */
import { describeRevenueCatError } from './errors';

export type PurchaseOperation = 'purchase_package' | 'purchase_product' | 'restore_purchases';

/** The phase and flow tags each operation has always reported under. */
const OPERATION_TAGS: Record<PurchaseOperation, { phase: string; flow: string }> = {
  purchase_package: { phase: 'purchase', flow: 'purchasePackage' },
  purchase_product: { phase: 'purchase', flow: 'purchaseProduct' },
  restore_purchases: { phase: 'restore', flow: 'restorePurchasesRevenueCat' },
};

/** What the failed call was buying; a restore buys nothing. */
export interface PurchaseTarget {
  productId?: string;
  packageIdentifier?: string;
}

export interface PurchaseFailureContext {
  tags: Record<string, string>;
  extra: Record<string, unknown>;
}

export function buildPurchaseFailureContext(
  error: unknown,
  operation: PurchaseOperation,
  target: PurchaseTarget = {},
): PurchaseFailureContext {
  const details = describeRevenueCatError(error);
  return {
    tags: {
      module: 'revenuecat',
      ...OPERATION_TAGS[operation],
      operation,
      rc_error_code: details.code ?? 'none',
      readable_error_code: details.readableErrorCode ?? 'none',
      underlying_domain: details.underlying?.domain ?? 'none',
      underlying_code: details.underlying?.code ?? 'none',
    },
    extra: {
      underlying_error_message: details.underlyingErrorMessage,
      underlying_readable_error_code: details.underlying?.readableErrorCode ?? null,
      product_id: target.productId ?? null,
      package_identifier: target.packageIdentifier ?? null,
    },
  };
}
