import { buildPurchaseFailureContext } from '../purchaseFailureReport';

const STORE_PROBLEM_TEXT = 'There was a problem with the App Store.';
const STOREKIT_TEXT = 'Cannot connect to iTunes Store';

/**
 * GOODPARTS-IOS-1P's shape as iOS hands it to JS: purchases-ios reports STORE_PROBLEM and
 * wraps the StoreKit error, which RCTUtils.mm copies into a nested NSUnderlyingError map
 * whose own `message` is only the bridge's "underlying error".
 */
function iosStoreProblem(): Error {
  return Object.assign(new Error(STORE_PROBLEM_TEXT), {
    code: '2',
    domain: 'RevenueCat.ErrorCode',
    userInfo: {
      readableErrorCode: 'STORE_PROBLEM',
      readable_error_code: 'STORE_PROBLEM',
      NSUnderlyingError: {
        code: 0,
        domain: 'SKErrorDomain',
        message: 'underlying error',
        userInfo: { NSLocalizedDescription: STOREKIT_TEXT },
      },
    },
  });
}

describe('buildPurchaseFailureContext', () => {
  it('tags an iOS STORE_PROBLEM with the StoreKit error it wraps and the product being bought', () => {
    expect(
      buildPurchaseFailureContext(iosStoreProblem(), 'purchase_package', {
        productId: 'com.feelingmindful.goodparts.annual',
        packageIdentifier: '$rc_annual',
      }),
    ).toEqual({
      tags: {
        module: 'revenuecat',
        phase: 'purchase',
        operation: 'purchase_package',
        flow: 'purchasePackage',
        rc_error_code: '2',
        readable_error_code: 'STORE_PROBLEM',
        underlying_domain: 'SKErrorDomain',
        underlying_code: '0',
      },
      extra: {
        underlying_error_message: STOREKIT_TEXT,
        underlying_readable_error_code: null,
        product_id: 'com.feelingmindful.goodparts.annual',
        package_identifier: '$rc_annual',
      },
    });
  });

  it('reads the Android shape, which sends the underlying text but no nested error', () => {
    const error = Object.assign(new Error(STORE_PROBLEM_TEXT), {
      code: '2',
      userInfo: {
        readableErrorCode: 'STORE_PROBLEM',
        underlyingErrorMessage: 'BillingClient is unavailable',
      },
    });
    const context = buildPurchaseFailureContext(error, 'purchase_product', {
      productId: 'com.feelingmindful.goodparts.monthly',
    });
    expect(context.tags).toMatchObject({
      phase: 'purchase',
      operation: 'purchase_product',
      flow: 'purchaseProduct',
      rc_error_code: '2',
      readable_error_code: 'STORE_PROBLEM',
      underlying_domain: 'none',
      underlying_code: 'none',
    });
    expect(context.extra).toEqual({
      underlying_error_message: 'BillingClient is unavailable',
      underlying_readable_error_code: null,
      product_id: 'com.feelingmindful.goodparts.monthly',
      package_identifier: null,
    });
  });

  it('carries the nested readable code when the wrapped error is RevenueCat’s own', () => {
    const error = Object.assign(new Error('Error performing request.'), {
      code: '10',
      userInfo: {
        readableErrorCode: 'NETWORK_ERROR',
        NSUnderlyingError: {
          code: '35',
          domain: 'RevenueCat.ErrorCode',
          userInfo: { readable_error_code: 'OFFLINE_CONNECTION_ERROR' },
        },
      },
    });
    const context = buildPurchaseFailureContext(error, 'restore_purchases');
    expect(context.tags).toMatchObject({
      phase: 'restore',
      operation: 'restore_purchases',
      flow: 'restorePurchasesRevenueCat',
      underlying_domain: 'RevenueCat.ErrorCode',
      underlying_code: '35',
    });
    expect(context.extra.underlying_readable_error_code).toBe('OFFLINE_CONNECTION_ERROR');
  });

  it('marks every code "none" for a value that did not come from RevenueCat, and has no product for a restore', () => {
    expect(buildPurchaseFailureContext(new Error('boom'), 'restore_purchases')).toEqual({
      tags: {
        module: 'revenuecat',
        phase: 'restore',
        operation: 'restore_purchases',
        flow: 'restorePurchasesRevenueCat',
        rc_error_code: 'none',
        readable_error_code: 'none',
        underlying_domain: 'none',
        underlying_code: 'none',
      },
      extra: {
        underlying_error_message: null,
        underlying_readable_error_code: null,
        product_id: null,
        package_identifier: null,
      },
    });
  });
});
