import {
  PRODUCT_LOAD_REPORT_MESSAGE,
  RC_ERROR_CODES,
  STOREFRONT_TIMEOUT_MS,
  buildProductLoadReport,
  classifyProductLoadFailure,
  failureSide,
  productsUnavailableReason,
  readStorefrontCountry,
} from '../productLoadReport';
import type { ProductLoadFailure, ProductSideOutcome } from '../loadPaywallProducts';
import { describeRevenueCatError } from '../errors';
import type { RevenueCatErrorDetails, RevenueCatUnderlyingError } from '../errors';

const PRODUCT_IDS = ['com.feelingmindful.goodparts.annual', 'com.feelingmindful.goodparts.monthly'];

function err(over: Partial<RevenueCatErrorDetails> = {}): RevenueCatErrorDetails {
  return { code: null, readableErrorCode: null, underlyingErrorMessage: null, message: null, underlying: null, ...over };
}

function cause(over: Partial<RevenueCatUnderlyingError> = {}): RevenueCatUnderlyingError {
  return { code: null, readableErrorCode: null, domain: null, message: null, ...over };
}

const threw = (error: RevenueCatErrorDetails): ProductSideOutcome => ({ status: 'threw', error });
const empty: ProductSideOutcome = { status: 'empty', error: null };
const none: ProductSideOutcome = { status: 'null', error: null };

function failure(over: Partial<ProductLoadFailure> = {}): ProductLoadFailure {
  return { offerings: empty, products: empty, currentOfferingId: null, offeringCount: null, ...over };
}

const configError = err({
  code: '23',
  readableErrorCode: 'CONFIGURATION_ERROR',
  underlyingErrorMessage:
    'None of the products registered in the RevenueCat dashboard could be fetched from App Store Connect.',
  message: 'There is an issue with your configuration. Check the underlying error for more details.',
});
const networkError = err({ code: '10', readableErrorCode: 'NETWORK_ERROR', message: 'Error performing request.' });

describe('RC_ERROR_CODES', () => {
  it('matches the numeric codes the SDK rejects with', () => {
    const { PURCHASES_ERROR_CODE } = jest.requireActual('@revenuecat/purchases-typescript-internal');
    expect(RC_ERROR_CODES).toEqual({
      STORE_PROBLEM: PURCHASES_ERROR_CODE.STORE_PROBLEM_ERROR,
      PURCHASE_NOT_ALLOWED: PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR,
      NETWORK: PURCHASES_ERROR_CODE.NETWORK_ERROR,
      CONFIGURATION: PURCHASES_ERROR_CODE.CONFIGURATION_ERROR,
      OFFLINE_CONNECTION: PURCHASES_ERROR_CODE.OFFLINE_CONNECTION_ERROR,
      PRODUCT_REQUEST_TIMED_OUT: PURCHASES_ERROR_CODE.PRODUCT_REQUEST_TIMED_OUT_ERROR,
    });
  });
});

describe('classifyProductLoadFailure', () => {
  it.each([
    ['the numeric code', err({ code: '23' })],
    ['readableErrorCode alone', err({ readableErrorCode: 'CONFIGURATION_ERROR' })],
    ['a differently spelled readableErrorCode', err({ readableErrorCode: 'ConfigurationError' })],
    ['the message alone', err({ message: 'There is an issue with your configuration.' })],
  ])('recognises a configuration error from %s', (_label, error) => {
    expect(classifyProductLoadFailure(failure({ offerings: threw(error) }))).toBe('configuration');
  });

  it.each([
    ['STORE_PROBLEM code', err({ code: '2' })],
    ['PURCHASE_NOT_ALLOWED code', err({ code: '3' })],
    ['STORE_PROBLEM readable code', err({ readableErrorCode: 'STORE_PROBLEM' })],
    ['PURCHASE_NOT_ALLOWED readable code', err({ readableErrorCode: 'PURCHASE_NOT_ALLOWED_ERROR' })],
    ['the billing-not-allowed message', err({ message: 'The device or user is not allowed to make the purchase.' })],
  ])('recognises a store problem from %s', (_label, error) => {
    expect(classifyProductLoadFailure(failure({ products: threw(error) }))).toBe('store');
  });

  it.each([
    ['NETWORK code', err({ code: '10' })],
    ['OFFLINE_CONNECTION code', err({ code: '35' })],
    ['NETWORK readable code', err({ readableErrorCode: 'NETWORK_ERROR' })],
    ['OFFLINE_CONNECTION readable code', err({ readableErrorCode: 'OFFLINE_CONNECTION_ERROR' })],
    ['PRODUCT_REQUEST_TIMED_OUT code', err({ code: '32' })],
    ['PRODUCT_REQUEST_TIMED_OUT readable code', err({ readableErrorCode: 'PRODUCT_REQUEST_TIMED_OUT_ERROR' })],
  ])('recognises a network error from %s', (_label, error) => {
    expect(classifyProductLoadFailure(failure({ offerings: threw(error) }))).toBe('network');
  });

  /**
   * purchases-ios wraps every product-fetch failure except a timeout in a ConfigurationError
   * (OfferingsManager.createErrorForEmptyResult), so code 23 alone does not mean the catalog
   * is misconfigured. The cause survives only as the underlying error.
   */
  describe('a ConfigurationError wrapping another error', () => {
    const wrapping = (underlying: RevenueCatUnderlyingError) => err({ ...configError, underlying });

    it.each([
      ['a NETWORK_ERROR', cause({ code: '10', readableErrorCode: 'NETWORK_ERROR' }), 'network'],
      ['an OFFLINE_CONNECTION code', cause({ code: '35' }), 'network'],
      ['a URL-loading failure', cause({ code: '-1009', domain: 'NSURLErrorDomain' }), 'network'],
      ['a STORE_PROBLEM', cause({ code: '2', readableErrorCode: 'STORE_PROBLEM' }), 'store'],
      ['an unrecognised error', cause({ code: '0', domain: 'SKErrorDomain' }), 'configuration'],
    ])('classifies one wrapping %s by its cause', (_label, underlying, category) => {
      expect(classifyProductLoadFailure(failure({ offerings: threw(wrapping(underlying)) }))).toBe(category);
    });

    it('reads the cause off the real iOS rejection and gives connection advice', () => {
      const rejection = Object.assign(new Error(configError.message ?? ''), {
        code: '23',
        userInfo: {
          readableErrorCode: 'CONFIGURATION_ERROR',
          readable_error_code: 'CONFIGURATION_ERROR',
          NSUnderlyingError: {
            code: '10',
            domain: 'RevenueCat.ErrorCode',
            message: 'underlying error',
            userInfo: { readable_error_code: 'NETWORK_ERROR', NSLocalizedDescription: 'Error performing request.' },
          },
        },
      });
      const wrapped = failure({ offerings: threw(describeRevenueCatError(rejection)) });
      expect(classifyProductLoadFailure(wrapped)).toBe('network');
      expect(productsUnavailableReason(wrapped)).toBe('network');
    });

    it('leaves an error that is not a ConfigurationError to its own code', () => {
      const store = err({ code: '2', underlying: cause({ readableErrorCode: 'NETWORK_ERROR' }) });
      expect(classifyProductLoadFailure(failure({ products: threw(store) }))).toBe('store');
    });
  });

  it('calls an unrecognised thrown error unknown', () => {
    expect(classifyProductLoadFailure(failure({ offerings: threw(err({ code: '16', message: 'Unexpected' })) }))).toBe(
      'unknown',
    );
    expect(classifyProductLoadFailure(failure({ offerings: threw(err()) }))).toBe('unknown');
  });

  it('calls both sides empty or null, with nothing thrown, an empty catalog', () => {
    expect(classifyProductLoadFailure(failure())).toBe('empty');
    expect(classifyProductLoadFailure(failure({ offerings: none, products: empty }))).toBe('empty');
  });

  it('treats a missing failure as unknown', () => {
    expect(classifyProductLoadFailure(null)).toBe('unknown');
  });

  it('ranks configuration over store over network over unknown across sides', () => {
    const unknown = err({ code: '16' });
    const store = err({ code: '2' });
    expect(classifyProductLoadFailure(failure({ offerings: threw(networkError), products: threw(configError) }))).toBe(
      'configuration',
    );
    expect(classifyProductLoadFailure(failure({ offerings: threw(configError), products: threw(networkError) }))).toBe(
      'configuration',
    );
    expect(classifyProductLoadFailure(failure({ offerings: threw(networkError), products: threw(store) }))).toBe('store');
    expect(classifyProductLoadFailure(failure({ offerings: threw(unknown), products: threw(networkError) }))).toBe(
      'network',
    );
  });
});

describe('productsUnavailableReason', () => {
  it('is network only for a network failure', () => {
    expect(productsUnavailableReason(failure({ offerings: threw(networkError) }))).toBe('network');
  });

  it('is store for configuration, store problems, and an empty catalog', () => {
    expect(productsUnavailableReason(failure({ offerings: threw(configError) }))).toBe('store');
    expect(productsUnavailableReason(failure({ products: threw(err({ code: '3' })) }))).toBe('store');
    expect(productsUnavailableReason(failure())).toBe('store');
  });

  it('is unknown for an unrecognised error or no failure at all', () => {
    expect(productsUnavailableReason(failure({ offerings: threw(err({ code: '16' })) }))).toBe('unknown');
    expect(productsUnavailableReason(null)).toBe('unknown');
  });
});

describe('failureSide', () => {
  it('names the side or sides that threw', () => {
    expect(failureSide(failure({ offerings: threw(configError) }))).toBe('offerings');
    expect(failureSide(failure({ products: threw(networkError) }))).toBe('products');
    expect(failureSide(failure({ offerings: threw(configError), products: threw(networkError) }))).toBe('both');
    expect(failureSide(failure())).toBe('none');
    expect(failureSide(null)).toBe('none');
  });
});

describe('readStorefrontCountry', () => {
  afterEach(() => jest.useRealTimers());

  it('returns the storefront country code', async () => {
    await expect(readStorefrontCountry({ getStorefront: async () => ({ countryCode: 'USA' }) })).resolves.toEqual({
      country: 'USA',
      error: null,
    });
  });

  it('returns no country, and no error, when the SDK has no storefront', async () => {
    await expect(readStorefrontCountry({ getStorefront: async () => null })).resolves.toEqual({ country: null, error: null });
    await expect(readStorefrontCountry({ getStorefront: async () => ({ countryCode: '' }) })).resolves.toEqual({
      country: null,
      error: null,
    });
  });

  it('says so when the SDK does not expose getStorefront', async () => {
    await expect(readStorefrontCountry({})).resolves.toEqual({ country: null, error: 'getStorefront unavailable' });
  });

  it('returns the rejection message instead of throwing', async () => {
    await expect(
      readStorefrontCountry({ getStorefront: () => Promise.reject(new Error('Purchases must be configured')) }),
    ).resolves.toEqual({ country: null, error: 'Purchases must be configured' });
    await expect(readStorefrontCountry({ getStorefront: () => Promise.reject(42) })).resolves.toEqual({
      country: null,
      error: '42',
    });
  });

  it('gives up after the timeout so a hung storefront cannot hold the report back', async () => {
    jest.useFakeTimers();
    const pending = readStorefrontCountry({ getStorefront: () => new Promise(() => {}) });
    await jest.advanceTimersByTimeAsync(STOREFRONT_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({
      country: null,
      error: `getStorefront timed out after ${STOREFRONT_TIMEOUT_MS}ms`,
    });
  });

  it('clears its timeout once the storefront answers', async () => {
    jest.useFakeTimers();
    await readStorefrontCountry({ getStorefront: async () => ({ countryCode: 'DEU' }) });
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('buildProductLoadReport', () => {
  it('builds the full capture for an App Store configuration failure', () => {
    const report = buildProductLoadReport({
      failure: failure({ offerings: threw(configError), products: empty }),
      attempts: 4,
      productIds: PRODUCT_IDS,
      storefront: { country: 'USA', error: null },
    });
    expect(report).toEqual({
      message: PRODUCT_LOAD_REPORT_MESSAGE,
      context: {
        level: 'warning',
        tags: {
          module: 'revenuecat',
          phase: 'bootstrap',
          operation: 'load_products',
          flow: 'revenuecat',
          rc_error_code: '23',
          readable_error_code: 'CONFIGURATION_ERROR',
          failure_side: 'offerings',
          failure_category: 'configuration',
          storefront: 'USA',
        },
        extra: {
          attempts: 4,
          product_ids: PRODUCT_IDS,
          current_offering_id: null,
          offering_count: null,
          offerings_status: 'threw',
          products_status: 'empty',
          offerings_error: configError,
          products_error: null,
          storefront_error: null,
        },
        fingerprint: ['revenuecat-products-unavailable', 'configuration'],
      },
    });
  });

  it('fingerprints network, store and empty-catalog failures apart', () => {
    const fingerprintOf = (f: ProductLoadFailure) =>
      buildProductLoadReport({ failure: f, attempts: 4, productIds: PRODUCT_IDS, storefront: { country: null, error: null } })
        .context.fingerprint;
    expect(fingerprintOf(failure({ offerings: threw(networkError) }))).toEqual([
      'revenuecat-products-unavailable',
      'network',
    ]);
    expect(fingerprintOf(failure({ products: threw(err({ code: '3' })) }))).toEqual([
      'revenuecat-products-unavailable',
      'store',
    ]);
    expect(fingerprintOf(failure())).toEqual(['revenuecat-products-unavailable', 'empty']);
  });

  it('tags the error that decided the category, not merely the first one', () => {
    const report = buildProductLoadReport({
      failure: failure({ offerings: threw(err({ code: '16' })), products: threw(networkError) }),
      attempts: 4,
      productIds: PRODUCT_IDS,
      storefront: { country: 'GBR', error: null },
    });
    expect(report.context.tags).toMatchObject({
      rc_error_code: '10',
      readable_error_code: 'NETWORK_ERROR',
      failure_side: 'both',
      failure_category: 'network',
    });
  });

  it('marks absent codes, an unavailable storefront, and the offering it did find', () => {
    const report = buildProductLoadReport({
      failure: failure({ offerings: empty, products: none, currentOfferingId: 'default', offeringCount: 1 }),
      attempts: 4,
      productIds: PRODUCT_IDS,
      storefront: { country: null, error: 'getStorefront timed out after 3000ms' },
    });
    expect(report.context.tags).toMatchObject({
      rc_error_code: 'none',
      readable_error_code: 'none',
      failure_side: 'none',
      failure_category: 'empty',
      storefront: 'unavailable',
    });
    expect(report.context.extra).toMatchObject({
      current_offering_id: 'default',
      offering_count: 1,
      offerings_status: 'empty',
      products_status: 'null',
      storefront_error: 'getStorefront timed out after 3000ms',
    });
  });

  it('tags a thrown error with a code but no readable code as none', () => {
    const report = buildProductLoadReport({
      failure: failure({ offerings: threw(err({ code: '16' })) }),
      attempts: 1,
      productIds: PRODUCT_IDS,
      storefront: { country: null, error: null },
    });
    expect(report.context.tags).toMatchObject({ rc_error_code: '16', readable_error_code: 'none' });
  });

  it('still reports when there is no failure detail at all', () => {
    const report = buildProductLoadReport({
      failure: null,
      attempts: 4,
      productIds: PRODUCT_IDS,
      storefront: { country: null, error: null },
    });
    expect(report.context.fingerprint).toEqual(['revenuecat-products-unavailable', 'unknown']);
    expect(report.context.extra).toMatchObject({
      current_offering_id: null,
      offering_count: null,
      offerings_status: null,
      products_status: null,
      offerings_error: null,
      products_error: null,
    });
  });
});
