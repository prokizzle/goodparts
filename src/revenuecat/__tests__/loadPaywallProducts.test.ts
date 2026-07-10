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
    expect(hasPurchasableContent({ offerings: [pkg as never], products: null, error: null })).toBe(true);
  });

  test('true when only direct products loaded', () => {
    expect(hasPurchasableContent({ offerings: [], products: [product as never], error: null })).toBe(true);
  });

  test('false when both are empty or null', () => {
    expect(hasPurchasableContent({ offerings: null, products: null, error: null })).toBe(false);
    expect(hasPurchasableContent({ offerings: [], products: [], error: 'x' })).toBe(false);
  });
});

describe('loadPaywallProducts', () => {
  test('returns packages and products when both fetches succeed', async () => {
    mockGetOfferings.mockResolvedValue({ current: { availablePackages: [pkg] } });
    mockGetProducts.mockResolvedValue([product]);
    await expect(loadPaywallProducts()).resolves.toEqual({
      offerings: [pkg],
      products: [product],
      error: null,
    });
  });

  test('returns null offerings when no current offering is configured', async () => {
    mockGetOfferings.mockResolvedValue({ current: null });
    mockGetProducts.mockResolvedValue([product]);
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toEqual([product]);
    expect(result.error).toBeNull();
  });

  test('offerings failure still returns products', async () => {
    mockGetOfferings.mockRejectedValue(new Error('OfferingsManager error 1'));
    mockGetProducts.mockResolvedValue([product]);
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toEqual([product]);
    expect(result.error).toContain('OfferingsManager error 1');
  });

  test('products failure still returns offerings and keeps the first error', async () => {
    mockGetOfferings.mockRejectedValue(new Error('first'));
    mockGetProducts.mockRejectedValue(new Error('second'));
    const result = await loadPaywallProducts();
    expect(result.offerings).toBeNull();
    expect(result.products).toBeNull();
    expect(result.error).toContain('first');
  });

  test('products-only failure reports the products error', async () => {
    mockGetOfferings.mockResolvedValue({ current: { availablePackages: [pkg] } });
    mockGetProducts.mockRejectedValue(new Error('store unreachable'));
    const result = await loadPaywallProducts();
    expect(result.offerings).toEqual([pkg]);
    expect(result.products).toBeNull();
    expect(result.error).toContain('store unreachable');
  });
});
