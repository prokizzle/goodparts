import {
  PRODUCT_RETRY_DELAYS_MS,
  hasPurchasableContent,
  loadPaywallProducts,
  nextProductRetryDelay,
} from '../loadPaywallProducts';

const mockGetOfferings = jest.fn();
const mockGetProducts = jest.fn();

jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    getOfferings: (...args: unknown[]) => mockGetOfferings(...args),
    getProducts: (...args: unknown[]) => mockGetProducts(...args),
  },
}));

afterEach(() => jest.clearAllMocks());

const pkg = { identifier: '$rc_annual' };
const product = { identifier: 'com.feelingmindful.goodparts.annual' };
const offering = (availablePackages: unknown[]) => ({ identifier: 'default', availablePackages });

const CONFIG_MESSAGE =
  'There is an issue with your configuration. Check the underlying error for more details. ' +
  'None of the products registered in the RevenueCat dashboard could be fetched from App Store Connect.';

/**
 * What react-native-purchases rejects with on iOS when App Store Connect has nothing to
 * sell: RN's reject(code, message, NSError), with no underlying error because StoreKit
 * returned no products rather than failing.
 */
function iosConfigurationError(): Error {
  return Object.assign(new Error(CONFIG_MESSAGE), {
    code: '23',
    domain: 'RevenueCat.ErrorCode',
    userInfo: {
      readableErrorCode: 'CONFIGURATION_ERROR',
      readable_error_code: 'CONFIGURATION_ERROR',
      NSLocalizedDescription: CONFIG_MESSAGE,
    },
  });
}

/** What it rejects with on Android: an Error whose userInfo is hybrid-common's info map. */
function androidError(code: string, message: string, info: Record<string, unknown>): Error {
  return Object.assign(new Error(message), { code, userInfo: { code: Number(code), message, ...info } });
}

describe('nextProductRetryDelay', () => {
  test('walks the backoff schedule then stops', () => {
    expect(nextProductRetryDelay(0)).toBe(PRODUCT_RETRY_DELAYS_MS[0]);
    expect(nextProductRetryDelay(1)).toBe(PRODUCT_RETRY_DELAYS_MS[1]);
    expect(nextProductRetryDelay(2)).toBe(PRODUCT_RETRY_DELAYS_MS[2]);
    expect(nextProductRetryDelay(3)).toBeNull();
  });

  test('rejects negative attempts', () => {
    expect(nextProductRetryDelay(-1)).toBeNull();
  });
});

describe('hasPurchasableContent', () => {
  test('true when the offering has packages', () => {
    expect(hasPurchasableContent({ offerings: [pkg as never], products: null, failure: null })).toBe(true);
  });

  test('true when only direct products loaded', () => {
    expect(hasPurchasableContent({ offerings: [], products: [product as never], failure: null })).toBe(true);
  });

  test('false when both are empty or null', () => {
    expect(hasPurchasableContent({ offerings: null, products: null, failure: null })).toBe(false);
    expect(hasPurchasableContent({ offerings: [], products: [], failure: null })).toBe(false);
  });
});

describe('loadPaywallProducts', () => {
  test('returns packages and products, and no failure, when both fetches succeed', async () => {
    mockGetOfferings.mockResolvedValue({ current: offering([pkg]), all: { default: offering([pkg]) } });
    mockGetProducts.mockResolvedValue([product]);
    await expect(loadPaywallProducts()).resolves.toEqual({
      offerings: [pkg],
      products: [product],
      failure: null,
    });
    expect(mockGetProducts).toHaveBeenCalledWith([
      'com.feelingmindful.goodparts.annual',
      'com.feelingmindful.goodparts.monthly',
    ]);
  });

  test('records a null side when no current offering is configured', async () => {
    mockGetOfferings.mockResolvedValue({ current: null, all: {} });
    mockGetProducts.mockResolvedValue([product]);
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toEqual([product]);
    expect(result.failure).toEqual({
      offerings: { status: 'null', error: null },
      products: { status: 'ok', error: null },
      currentOfferingId: null,
      offeringCount: 0,
    });
  });

  test('counts zero offerings when the SDK omits the all map', async () => {
    mockGetOfferings.mockResolvedValue({ current: null });
    mockGetProducts.mockResolvedValue([product]);
    const result = await loadPaywallProducts();
    expect(result.failure?.offeringCount).toBe(0);
  });

  test('a current offering with zero packages and an empty product list are both "empty"', async () => {
    mockGetOfferings.mockResolvedValue({
      current: offering([]),
      all: { default: offering([]), legacy: { identifier: 'legacy', availablePackages: [] } },
    });
    mockGetProducts.mockResolvedValue([]);
    const result = await loadPaywallProducts();
    expect(result.offerings).toEqual([]);
    expect(result.products).toEqual([]);
    expect(result.failure).toEqual({
      offerings: { status: 'empty', error: null },
      products: { status: 'empty', error: null },
      currentOfferingId: 'default',
      offeringCount: 2,
    });
    expect(hasPurchasableContent(result)).toBe(false);
  });

  test('products empty while offerings threw the iOS ConfigurationError', async () => {
    mockGetOfferings.mockRejectedValue(iosConfigurationError());
    mockGetProducts.mockResolvedValue([]);
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toEqual([]);
    expect(result.failure).toEqual({
      offerings: {
        status: 'threw',
        error: {
          code: '23',
          readableErrorCode: 'CONFIGURATION_ERROR',
          underlyingErrorMessage: null,
          message: CONFIG_MESSAGE,
          underlying: null,
        },
      },
      products: { status: 'empty', error: null },
      currentOfferingId: null,
      offeringCount: null,
    });
  });

  test('both sides rejecting with the Android Error shape keep each side’s own error', async () => {
    mockGetOfferings.mockRejectedValue(
      androidError('10', 'Error performing request.', {
        readableErrorCode: 'NETWORK_ERROR',
        underlyingErrorMessage: 'Unable to resolve host',
      }),
    );
    mockGetProducts.mockRejectedValue(
      androidError('2', 'There was a problem with the store.', {
        readableErrorCode: 'STORE_PROBLEM',
        underlyingErrorMessage: '',
      }),
    );
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toBeNull();
    expect(result.failure?.offerings).toEqual({
      status: 'threw',
      error: {
        code: '10',
        readableErrorCode: 'NETWORK_ERROR',
        underlyingErrorMessage: 'Unable to resolve host',
        message: 'Error performing request.',
        underlying: null,
      },
    });
    expect(result.failure?.products).toEqual({
      status: 'threw',
      error: {
        code: '2',
        readableErrorCode: 'STORE_PROBLEM',
        underlyingErrorMessage: null,
        message: 'There was a problem with the store.',
        underlying: null,
      },
    });
  });

  test('offerings failure still returns products', async () => {
    mockGetOfferings.mockRejectedValue(new Error('OfferingsManager error 1'));
    mockGetProducts.mockResolvedValue([product]);
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toEqual([product]);
    expect(result.failure?.offerings.error?.message).toBe('OfferingsManager error 1');
    expect(result.failure?.products).toEqual({ status: 'ok', error: null });
  });

  test('products-only failure still returns offerings', async () => {
    mockGetOfferings.mockResolvedValue({ current: offering([pkg]), all: { default: offering([pkg]) } });
    mockGetProducts.mockRejectedValue(new Error('store unreachable'));
    const result = await loadPaywallProducts();
    expect(result.offerings).toEqual([pkg]);
    expect(result.products).toBeNull();
    expect(result.failure).toEqual({
      offerings: { status: 'ok', error: null },
      products: {
        status: 'threw',
        error: {
          code: null,
          readableErrorCode: null,
          underlyingErrorMessage: null,
          message: 'store unreachable',
          underlying: null,
        },
      },
      currentOfferingId: 'default',
      offeringCount: 1,
    });
  });

  test('a product list the SDK resolved as null is recorded as a null side', async () => {
    mockGetOfferings.mockResolvedValue({ current: offering([pkg]), all: { default: offering([pkg]) } });
    mockGetProducts.mockResolvedValue(null);
    const result = await loadPaywallProducts();
    expect(result.products).toBeNull();
    expect(result.failure?.products).toEqual({ status: 'null', error: null });
  });
});
