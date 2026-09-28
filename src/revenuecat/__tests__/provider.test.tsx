import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import Purchases from 'react-native-purchases';

import { RevenueCatProvider, useRevenueCat } from '../provider';
import { PRODUCT_RETRY_DELAYS_MS, loadPaywallProducts } from '../loadPaywallProducts';
import { identifyRevenueCatUser } from '../config';
import { syncGoodPartsPostHogUser } from '../../services/posthog';
import type { PaywallProductsResult } from '../loadPaywallProducts';
import type { RevenueCatErrorDetails } from '../errors';

jest.mock('@sentry/react-native', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }));
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    getCustomerInfo: jest.fn(),
    getAppUserID: jest.fn(),
    isAnonymous: jest.fn(),
    logOut: jest.fn(),
    invalidateCustomerInfoCache: jest.fn(),
    getStorefront: jest.fn(),
    purchasePackage: jest.fn(),
    purchaseStoreProduct: jest.fn(),
    restorePurchases: jest.fn(),
  },
}));
jest.mock('../config', () => ({
  ENTITLEMENT_ID: 'GoodParts Pro',
  PRODUCT_IDS: {
    annual: 'com.feelingmindful.goodparts.annual',
    monthly: 'com.feelingmindful.goodparts.monthly',
  },
  configureRevenueCat: jest.fn(),
  identifyRevenueCatUser: jest.fn(),
}));
jest.mock('../loadPaywallProducts', () => ({
  ...jest.requireActual('../loadPaywallProducts'),
  loadPaywallProducts: jest.fn(),
}));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../services/posthog', () => ({ syncGoodPartsPostHogUser: jest.fn(() => true) }));
const mockJournalSession = {
  uid: null as string | null,
  isAnonymous: false,
  sessionEpoch: 0,
  posthogAliasPrevious: false,
};
jest.mock('../../store/journalStore', () => ({
  useJournalStore: Object.assign(
    (select: (s: { uid: string | null; isAnonymous: boolean; sessionEpoch: number }) => unknown) => select(mockJournalSession),
    { getState: () => ({ ...mockJournalSession }) },
  ),
}));

const mockLoad = loadPaywallProducts as jest.Mock;
const mockIdentify = identifyRevenueCatUser as jest.Mock;
const mockSyncPostHog = syncGoodPartsPostHogUser as jest.Mock;
const mockPurchases = Purchases as unknown as {
  getCustomerInfo: jest.Mock;
  getAppUserID: jest.Mock;
  isAnonymous: jest.Mock;
  logOut: jest.Mock;
  invalidateCustomerInfoCache: jest.Mock;
  getStorefront: jest.Mock;
  purchasePackage: jest.Mock;
  purchaseStoreProduct: jest.Mock;
  restorePurchases: jest.Mock;
};
const EXHAUST_MS = PRODUCT_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);

const configError: RevenueCatErrorDetails = {
  code: '23',
  readableErrorCode: 'CONFIGURATION_ERROR',
  underlyingErrorMessage: 'None of the products registered in the RevenueCat dashboard could be fetched.',
  message: 'There is an issue with your configuration. Check the underlying error for more details.',
  underlying: null,
};
const networkError: RevenueCatErrorDetails = {
  code: '10',
  readableErrorCode: 'NETWORK_ERROR',
  underlyingErrorMessage: null,
  message: 'Error performing request.',
  underlying: null,
};

function unsellable(error: RevenueCatErrorDetails): PaywallProductsResult {
  return {
    offerings: null,
    products: [],
    failure: {
      offerings: { status: 'threw', error },
      products: { status: 'empty', error: null },
      currentOfferingId: null,
      offeringCount: null,
    },
  };
}

const sellable: PaywallProductsResult = {
  offerings: [{ identifier: '$rc_annual' } as never],
  products: [],
  failure: {
    offerings: { status: 'ok', error: null },
    products: { status: 'empty', error: null },
    currentOfferingId: 'default',
    offeringCount: 1,
  },
};

let ctx: ReturnType<typeof useRevenueCat> | null = null;
let rerenderProvider: (() => Promise<void>) | null = null;
function Probe() {
  ctx = useRevenueCat();
  return null;
}
function current() {
  if (!ctx) throw new Error('provider not rendered');
  return ctx;
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Mounts, then lets every retry run out so the launch cycle ends unavailable. */
async function mountExhausted(error: RevenueCatErrorDetails) {
  mockLoad.mockResolvedValue(unsellable(error));
  await mount();
  await advance(EXHAUST_MS);
  await advance(0);
  expect(current().productsUnavailable).toBe(true);
  mockLoad.mockClear();
}

async function mount() {
  const view = await render(
    <RevenueCatProvider>
      <Probe />
    </RevenueCatProvider>,
  );
  rerenderProvider = () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>);
  await advance(0);
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  ctx = null;
  rerenderProvider = null;
  Object.assign(mockJournalSession, { uid: null, isAnonymous: false, sessionEpoch: 0, posthogAliasPrevious: false });
  mockIdentify.mockResolvedValue(null);
  mockPurchases.getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } });
  mockPurchases.getAppUserID.mockResolvedValue('persisted-user');
  mockPurchases.isAnonymous.mockResolvedValue(true);
  mockPurchases.logOut.mockResolvedValue({ entitlements: { active: {} } });
  mockPurchases.getStorefront.mockResolvedValue({ countryCode: 'USA' });
});

afterEach(() => jest.useRealTimers());

describe('RevenueCatProvider PostHog identity', () => {
  it('resets an anonymous boot identity before aliasing the journal uid', async () => {
    Object.assign(mockJournalSession, {
      uid: 'anonymous-user', isAnonymous: true, sessionEpoch: 1, posthogAliasPrevious: true,
    });

    await mount();

    expect(mockSyncPostHog).toHaveBeenNthCalledWith(1, null);
    expect(mockSyncPostHog).toHaveBeenCalledWith('anonymous-user', true);
  });

  it('syncs PostHog identity even when RevenueCat bootstrap fails', async () => {
    Object.assign(mockJournalSession, { uid: 'user-1', isAnonymous: false, sessionEpoch: 1 });
    mockPurchases.getCustomerInfo.mockRejectedValue(new Error('bootstrap down'));

    await mount();

    expect(current().error).toContain('bootstrap down');
    expect(mockSyncPostHog).toHaveBeenCalledWith('user-1', false);
    expect(mockPurchases.logOut).toHaveBeenCalledTimes(1);
  });
});

describe('RevenueCatProvider product loading', () => {
  it('reports once at exhaustion with the store reason, storefront and fingerprint', async () => {
    mockLoad.mockResolvedValue(unsellable(configError));
    await mount();
    expect(current().productsUnavailable).toBe(false);

    await advance(EXHAUST_MS);
    await advance(0);

    expect(mockLoad).toHaveBeenCalledTimes(PRODUCT_RETRY_DELAYS_MS.length + 1);
    expect(current().productsUnavailable).toBe(true);
    expect(current().productsUnavailableReason).toBe('store');
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      'RevenueCat offerings unavailable after retries',
      expect.objectContaining({
        fingerprint: ['revenuecat-products-unavailable', 'configuration'],
        tags: expect.objectContaining({
          rc_error_code: '23',
          readable_error_code: 'CONFIGURATION_ERROR',
          failure_side: 'offerings',
          storefront: 'USA',
        }),
        extra: expect.objectContaining({
          attempts: PRODUCT_RETRY_DELAYS_MS.length + 1,
          product_ids: ['com.feelingmindful.goodparts.annual', 'com.feelingmindful.goodparts.monthly'],
        }),
      }),
    );
  });

  it('keeps the network reason for a network failure', async () => {
    mockLoad.mockResolvedValue(unsellable(networkError));
    await mount();
    await advance(EXHAUST_MS);
    await advance(0);
    expect(current().productsUnavailableReason).toBe('network');
  });

  it('still reports when the storefront cannot be read', async () => {
    mockLoad.mockResolvedValue(unsellable(configError));
    mockPurchases.getStorefront.mockRejectedValue(new Error('no storefront'));
    await mount();
    await advance(EXHAUST_MS);
    await advance(0);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      'RevenueCat offerings unavailable after retries',
      expect.objectContaining({
        tags: expect.objectContaining({ storefront: 'unavailable' }),
        extra: expect.objectContaining({ storefront_error: 'no storefront' }),
      }),
    );
  });

  /**
   * The open-time refresh must not clear `productsUnavailable`: the trial gate fails open
   * only while it is set (src/data/trial.ts), and the recording provider opens this paywall
   * on its own after a trial_exhausted rejection. Clearing it would lock recording for the
   * whole retry ladder and hide the reason and Try Again behind skeletons.
   */
  it('keeps the unavailable state and reason while the open-time refresh runs, then clears them on success', async () => {
    await mountExhausted(networkError);
    const refresh = deferred<PaywallProductsResult>();
    mockLoad.mockReturnValueOnce(refresh.promise);

    await act(async () => {
      current().loadProductsIfUnavailable();
    });
    await advance(0);

    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(current().productsUnavailable).toBe(true);
    expect(current().productsUnavailableReason).toBe('network');

    await act(async () => {
      refresh.resolve(sellable);
    });
    await advance(0);

    expect(current().productsUnavailable).toBe(false);
    expect(current().productsUnavailableReason).toBeNull();
    expect(current().offerings).toEqual(sellable.offerings);
  });

  it('keeps the unavailable state across the refresh retries, and updates the reason when it gives up again', async () => {
    await mountExhausted(networkError);
    mockLoad.mockResolvedValue(unsellable(configError));

    await act(async () => {
      current().loadProductsIfUnavailable();
    });
    await advance(PRODUCT_RETRY_DELAYS_MS[0]);
    expect(current().productsUnavailable).toBe(true);
    expect(current().productsUnavailableReason).toBe('network');

    await advance(EXHAUST_MS);
    await advance(0);

    expect(mockLoad).toHaveBeenCalledTimes(PRODUCT_RETRY_DELAYS_MS.length + 1);
    expect(current().productsUnavailable).toBe(true);
    expect(current().productsUnavailableReason).toBe('store');
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
  });

  it('does not start a second refresh when the paywall reopens while one is running', async () => {
    await mountExhausted(networkError);
    mockLoad.mockReturnValue(new Promise(() => {}));

    await act(async () => {
      current().loadProductsIfUnavailable();
    });
    await act(async () => {
      current().loadProductsIfUnavailable();
    });

    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('starts one refresh for two opens in the same tick', async () => {
    await mountExhausted(networkError);
    mockLoad.mockReturnValue(new Promise(() => {}));

    await act(async () => {
      const rc = current();
      rc.loadProductsIfUnavailable();
      rc.loadProductsIfUnavailable();
    });

    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('clears the unavailable state when the user presses Try Again', async () => {
    await mountExhausted(networkError);
    mockLoad.mockReturnValue(new Promise(() => {}));

    await act(async () => {
      current().retryLoadProducts();
    });

    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(current().productsUnavailable).toBe(false);
    expect(current().productsUnavailableReason).toBeNull();
  });

  it('does not restart a cycle that is still retrying, or one that already loaded', async () => {
    mockLoad.mockResolvedValue(unsellable(networkError));
    await mount();
    expect(mockLoad).toHaveBeenCalledTimes(1);

    await act(async () => {
      current().loadProductsIfUnavailable();
    });
    await advance(0);
    expect(mockLoad).toHaveBeenCalledTimes(1);

    mockLoad.mockResolvedValue(sellable);
    await advance(PRODUCT_RETRY_DELAYS_MS[0]);
    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(current().offerings).toEqual(sellable.offerings);

    await act(async () => {
      current().loadProductsIfUnavailable();
    });
    await advance(0);
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it('does not load products on paywall open when bootstrap failed', async () => {
    mockPurchases.getCustomerInfo.mockRejectedValue(new Error('bootstrap down'));
    await mount();
    expect(current().error).toContain('bootstrap down');
    await act(async () => {
      current().loadProductsIfUnavailable();
    });
    await advance(0);
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('reports a load that throws instead of swallowing it, and settles on Try Again', async () => {
    mockLoad.mockRejectedValueOnce(new Error('boom'));
    await mount();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'revenuecat.productLoad' }) }),
    );
    expect(current().productsUnavailable).toBe(true);
    expect(current().productsUnavailableReason).toBe('unknown');
  });

  it('reports a throwing scheduled retry under its own flow tag', async () => {
    mockLoad.mockResolvedValueOnce(unsellable(networkError)).mockRejectedValueOnce({ message: 'plain rejection' });
    await mount();
    await advance(PRODUCT_RETRY_DELAYS_MS[0]);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'plain rejection' }),
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'revenuecat.productRetry' }) }),
    );
    expect((Sentry.captureException as jest.Mock).mock.calls[0][0]).toBeInstanceOf(Error);
    expect(current().productsUnavailable).toBe(true);
  });

  it('reports a superseded cycle that throws without overwriting the newer cycle', async () => {
    const launch = deferred<PaywallProductsResult>();
    mockLoad.mockReturnValueOnce(launch.promise).mockResolvedValue(sellable);
    await mount();

    await act(async () => {
      current().retryLoadProducts();
    });
    await advance(0);
    expect(current().offerings).toEqual(sellable.offerings);

    await act(async () => {
      launch.reject(new Error('late boom'));
    });
    await advance(0);

    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'late boom' }),
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'revenuecat.productLoad' }) }),
    );
    expect(current().productsUnavailable).toBe(false);
    expect(current().productsUnavailableReason).toBeNull();
  });

  it('reports a cycle that throws after unmount without touching state', async () => {
    const launch = deferred<PaywallProductsResult>();
    mockLoad.mockReturnValueOnce(launch.promise);
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(
      <RevenueCatProvider>
        <Probe />
      </RevenueCatProvider>,
    );
    await advance(0);
    const lastSeen = current();

    await screen.unmount();
    await act(async () => {
      launch.reject(new Error('after unmount'));
    });
    await advance(0);

    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'after unmount' }),
      expect.objectContaining({ tags: expect.objectContaining({ flow: 'revenuecat.productLoad' }) }),
    );
    expect(current()).toBe(lastSeen);
    expect(lastSeen.productsUnavailable).toBe(false);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('RevenueCatProvider purchase failures', () => {
  const storeProblem = Object.assign(new Error('There was a problem with the App Store.'), {
    code: '2',
    userInfo: {
      readableErrorCode: 'STORE_PROBLEM',
      NSUnderlyingError: {
        code: 0,
        domain: 'SKErrorDomain',
        userInfo: { NSLocalizedDescription: 'Cannot connect to iTunes Store' },
      },
    },
  });
  const annual = { identifier: '$rc_annual', product: { identifier: 'com.feelingmindful.goodparts.annual' } };

  beforeEach(() => mockLoad.mockResolvedValue(sellable));

  it('reports a failed package purchase with the StoreKit cause and the package it was buying', async () => {
    mockPurchases.purchasePackage.mockRejectedValue(storeProblem);
    await mount();
    await expect(current().purchasePackage(annual as never)).rejects.toBe(storeProblem);
    expect(Sentry.captureException).toHaveBeenCalledWith(storeProblem, {
      tags: expect.objectContaining({
        operation: 'purchase_package',
        flow: 'purchasePackage',
        readable_error_code: 'STORE_PROBLEM',
        underlying_domain: 'SKErrorDomain',
        underlying_code: '0',
      }),
      extra: expect.objectContaining({
        underlying_error_message: 'Cannot connect to iTunes Store',
        product_id: 'com.feelingmindful.goodparts.annual',
        package_identifier: '$rc_annual',
      }),
    });
  });

  it('reports a failed product purchase with the product it was buying', async () => {
    mockPurchases.purchaseStoreProduct.mockRejectedValue(storeProblem);
    await mount();
    const monthly = { identifier: 'com.feelingmindful.goodparts.monthly' };
    await expect(current().purchaseProduct(monthly as never)).rejects.toBe(storeProblem);
    expect(Sentry.captureException).toHaveBeenCalledWith(storeProblem, {
      tags: expect.objectContaining({ operation: 'purchase_product', flow: 'purchaseProduct' }),
      extra: expect.objectContaining({ product_id: 'com.feelingmindful.goodparts.monthly', package_identifier: null }),
    });
  });

  it('reports a failed restore with the SDK codes and no product', async () => {
    mockPurchases.restorePurchases.mockRejectedValue(storeProblem);
    await mount();
    await expect(current().restorePurchases()).rejects.toBe(storeProblem);
    expect(Sentry.captureException).toHaveBeenCalledWith(storeProblem, {
      tags: expect.objectContaining({
        phase: 'restore',
        operation: 'restore_purchases',
        rc_error_code: '2',
      }),
      extra: expect.objectContaining({ product_id: null }),
    });
  });

  it('does not report an expected restore guard error when bootstrap failed', async () => {
    mockPurchases.getCustomerInfo.mockRejectedValueOnce(new Error('not configured'));
    await mount();
    (Sentry.captureException as jest.Mock).mockClear();

    await expect(current().restorePurchases()).rejects.toThrow('unavailable');
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('still leaves a cancelled purchase unreported', async () => {
    mockPurchases.purchasePackage.mockRejectedValue({ userCancelled: true });
    await mount();
    await expect(current().purchasePackage(annual as never)).rejects.toEqual({ userCancelled: true });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('clears old entitlements on account switch and discards an in-flight purchase result', async () => {
    const active = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    const purchase = deferred<{ customerInfo: typeof active }>();
    mockPurchases.getCustomerInfo.mockResolvedValue(active);
    mockPurchases.purchasePackage.mockReturnValue(purchase.promise);
    mockIdentify.mockResolvedValue({ entitlements: { active: {} } });
    await mount();
    expect(current().isPro).toBe(true);

    let purchaseResult!: Promise<unknown>;
    await act(async () => {
      purchaseResult = current().purchasePackage(annual as never);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockPurchases.purchasePackage).toHaveBeenCalledTimes(1);
    Object.assign(mockJournalSession, { uid: 'new-account', isAnonymous: false, sessionEpoch: 1 });
    await act(async () => {
      await rerenderProvider?.();
      await Promise.resolve();
    });
    expect(current().customerInfo).toBeNull();

    await act(async () => {
      purchase.resolve({ customerInfo: active });
      await expect(purchaseResult).rejects.toThrow('Auth session changed');
      await Promise.resolve();
    });
    expect(current().isPro).toBe(false);
  });
});

// GOO-764. What a take refused by the trial gate asks before deciding between waiting for the
// purchase to reach the server and the paywall. isPro is RevenueCat's cached customer info, and a
// subscription that lapsed or was transferred since the last refresh can still read as held.
describe('RevenueCatProvider refreshEntitlement', () => {
  const active = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
  const inactive = { entitlements: { active: {} } };

  beforeEach(() => {
    mockLoad.mockResolvedValue(sellable);
    mockPurchases.invalidateCustomerInfoCache.mockResolvedValue(undefined);
  });

  it('drops the cached customer info, asks RevenueCat again, and answers from the fresh copy', async () => {
    mockPurchases.getCustomerInfo.mockResolvedValueOnce(active);
    await mount();
    expect(current().isPro).toBe(true);

    mockPurchases.getCustomerInfo.mockResolvedValueOnce(inactive);
    let answer: boolean | undefined;
    await act(async () => {
      answer = await current().refreshEntitlement();
    });

    expect(answer).toBe(false);
    // isPro follows the fresh copy, so every later read agrees with the answer.
    expect(current().isPro).toBe(false);
    expect(mockPurchases.invalidateCustomerInfoCache).toHaveBeenCalledTimes(1);
    expect(mockPurchases.invalidateCustomerInfoCache.mock.invocationCallOrder[0]).toBeLessThan(
      mockPurchases.getCustomerInfo.mock.invocationCallOrder[1],
    );
  });

  it('answers true for an entitlement the cached copy had not seen yet', async () => {
    await mount();
    expect(current().isPro).toBe(false);

    mockPurchases.getCustomerInfo.mockResolvedValueOnce(active);
    let answer: boolean | undefined;
    await act(async () => {
      answer = await current().refreshEntitlement();
    });

    expect(answer).toBe(true);
    expect(current().isPro).toBe(true);
  });

  it('rejects, and reports it, when RevenueCat cannot be asked', async () => {
    await mount();
    const offline = new Error('offline');
    mockPurchases.getCustomerInfo.mockRejectedValueOnce(offline);
    await expect(current().refreshEntitlement()).rejects.toBe(offline);
    expect(Sentry.captureException).toHaveBeenCalledWith(offline, {
      tags: expect.objectContaining({ operation: 'get_customer_info', flow: 'refreshEntitlement' }),
    });

    const stuck = new Error('cache');
    mockPurchases.invalidateCustomerInfoCache.mockRejectedValueOnce(stuck);
    await expect(current().refreshEntitlement()).rejects.toBe(stuck);
    expect(Sentry.captureException).toHaveBeenCalledWith(stuck, expect.anything());
  });

  it('rejects without calling into the SDK when RevenueCat never configured', async () => {
    mockPurchases.getCustomerInfo.mockRejectedValue(new Error('bootstrap down'));
    await mount();
    (Sentry.captureException as jest.Mock).mockClear();

    await expect(current().refreshEntitlement()).rejects.toThrow('unavailable');
    expect(mockPurchases.invalidateCustomerInfoCache).not.toHaveBeenCalled();
    expect(mockPurchases.getCustomerInfo).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('leaves the plain refresh as it was: no cache drop, reported under its own flow', async () => {
    await mount();
    await act(async () => {
      await current().refreshCustomerInfo();
    });
    expect(mockPurchases.invalidateCustomerInfoCache).not.toHaveBeenCalled();

    const offline = new Error('offline');
    mockPurchases.getCustomerInfo.mockRejectedValueOnce(offline);
    await expect(current().refreshCustomerInfo()).rejects.toBe(offline);
    expect(Sentry.captureException).toHaveBeenCalledWith(offline, {
      tags: expect.objectContaining({ flow: 'refreshCustomerInfo' }),
    });
  });
});
