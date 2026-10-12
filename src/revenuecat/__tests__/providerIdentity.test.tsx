import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import Purchases from 'react-native-purchases';

import { RevenueCatProvider, isIntentionalIdentityGuard, revenueCatNeedsLogout, useRevenueCat } from '../provider';
import * as Sentry from '@sentry/react-native';
import { identifyRevenueCatUser } from '../config';
import { loadPaywallProducts } from '../loadPaywallProducts';
import { syncGoodPartsPostHogUser } from '../../services/posthog';

jest.mock('@sentry/react-native', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }));
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    getCustomerInfo: jest.fn(),
    getAppUserID: jest.fn(),
    isAnonymous: jest.fn(),
    invalidateCustomerInfoCache: jest.fn(),
    getStorefront: jest.fn(),
    logOut: jest.fn(),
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
jest.mock('../../services/posthog', () => ({ syncGoodPartsPostHogUser: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));

let mockUid: string | null = null;
let mockSessionEpoch = 0;
let mockIsAnonymous = false;
let mockAliasPrevious = false;
let mockIsLoading = false;
let context: ReturnType<typeof useRevenueCat> | null = null;
jest.mock('../../store/journalStore', () => ({
  useJournalStore: Object.assign(
    (select: (s: { uid: string | null; sessionEpoch: number; isAnonymous: boolean; posthogAliasPrevious: boolean; isLoading: boolean }) => unknown) => select({
      uid: mockUid,
      sessionEpoch: mockSessionEpoch,
      isAnonymous: mockIsAnonymous,
      posthogAliasPrevious: mockAliasPrevious,
      isLoading: mockIsLoading,
    }),
    { getState: () => ({ uid: mockUid, sessionEpoch: mockSessionEpoch, isAnonymous: mockIsAnonymous, posthogAliasPrevious: mockAliasPrevious, isLoading: mockIsLoading }) },
  ),
}));

const mockIdentifyRevenueCatUser = identifyRevenueCatUser as jest.Mock;
const mockLoadPaywallProducts = loadPaywallProducts as jest.Mock;
const mockSyncGoodPartsPostHogUser = syncGoodPartsPostHogUser as jest.Mock;
const mockPurchases = Purchases as unknown as {
  getCustomerInfo: jest.Mock;
  getAppUserID: jest.Mock;
  isAnonymous: jest.Mock;
  getStorefront: jest.Mock;
  logOut: jest.Mock;
  restorePurchases: jest.Mock;
};

function Probe() {
  context = useRevenueCat();
  return null;
}

async function mountProvider() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <RevenueCatProvider>
        <Probe />
      </RevenueCatProvider>,
    );
  });
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUid = null;
  mockSessionEpoch = 0;
  mockIsAnonymous = false;
  mockAliasPrevious = false;
  mockIsLoading = false;
  context = null;
  mockPurchases.getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } });
  mockPurchases.getAppUserID.mockResolvedValue('persisted-user');
  mockPurchases.isAnonymous.mockResolvedValue(true);
  mockPurchases.getStorefront.mockResolvedValue({ countryCode: 'USA' });
  mockPurchases.logOut.mockResolvedValue({ entitlements: { active: {} } });
  mockSyncGoodPartsPostHogUser.mockReturnValue(true);
  mockIdentifyRevenueCatUser.mockResolvedValue({ entitlements: { active: {} } });
  mockLoadPaywallProducts.mockResolvedValue({
    offerings: [{ identifier: '$rc_annual' } as never],
    products: [],
    failure: {
      offerings: { status: 'ok', error: null },
      products: { status: 'empty', error: null },
      currentOfferingId: 'default',
      offeringCount: 1,
    },
  });
});

describe('revenueCatNeedsLogout', () => {
  const base = {
    sdkIsAnonymous: true as boolean | null,
    sdkAppUserId: '$RCAnonymousID',
    previousUid: null as string | null,
    uid: 'user-1' as string | null,
    isAnonymous: false,
    aliasPrevious: false,
  };

  it('logs out an anonymous SDK customer before a permanent session that is not a claim', () => {
    expect(revenueCatNeedsLogout(base)).toBe(true);
  });

  it('keeps an anonymous SDK customer for a claim and for an anonymous journal', () => {
    expect(revenueCatNeedsLogout({ ...base, aliasPrevious: true })).toBe(false);
    expect(revenueCatNeedsLogout({ ...base, isAnonymous: true })).toBe(false);
    expect(revenueCatNeedsLogout({ ...base, uid: null })).toBe(false);
  });

  it('logs out a prior anonymous journal customer before an unrelated anonymous session', () => {
    expect(revenueCatNeedsLogout({
      ...base,
      previousUid: 'anon-a',
      uid: 'anon-b',
      isAnonymous: true,
    })).toBe(true);
    expect(revenueCatNeedsLogout({
      ...base,
      previousUid: 'anon-a',
      uid: 'user-b',
      isAnonymous: false,
      aliasPrevious: true,
    })).toBe(false);
  });

  it('logs out a permanent SDK customer that is not this journal user', () => {
    expect(revenueCatNeedsLogout({ ...base, sdkIsAnonymous: false, sdkAppUserId: 'other' })).toBe(true);
    expect(revenueCatNeedsLogout({ ...base, sdkIsAnonymous: false, sdkAppUserId: 'user-1' })).toBe(false);
    expect(revenueCatNeedsLogout({ ...base, sdkIsAnonymous: false, uid: null })).toBe(true);
    expect(revenueCatNeedsLogout({ ...base, sdkIsAnonymous: null, uid: 'user-1', sdkAppUserId: 'user-1' })).toBe(false);
  });
});

describe('isIntentionalIdentityGuard', () => {
  it('recognises the session guards restore must not report', () => {
    expect(isIntentionalIdentityGuard(new Error('Purchases are unavailable right now. Please try again later.'))).toBe(true);
    expect(isIntentionalIdentityGuard(new Error('RevenueCat identity is not ready.'))).toBe(true);
    expect(isIntentionalIdentityGuard(new Error('Auth session changed before restoring purchases.'))).toBe(true);
    expect(isIntentionalIdentityGuard(new Error('store rejected the restore'))).toBe(false);
    expect(isIntentionalIdentityGuard('nope')).toBe(false);
  });
});

describe('RevenueCatProvider identity sync', () => {
  it('aligns PostHog after RevenueCat logs the current journal uid in', async () => {
    mockUid = 'anon-1';
    mockAliasPrevious = true;
    await mountProvider();

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-1'));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('anon-1', true);
  });

  it('resets PostHog before aliasing a settled anonymous bootstrap session', async () => {
    mockUid = 'anon-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    await mountProvider();

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-1'));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenNthCalledWith(1, null);
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('anon-1', true);
  });

  it('waits for a required RevenueCat logout before aliasing a claimed session', async () => {
    mockUid = 'user-1';
    mockIsAnonymous = false;
    mockAliasPrevious = true;
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('previous-user');
    let resolveLogout!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.logOut.mockReturnValueOnce(new Promise((resolve) => { resolveLogout = resolve; }));
    await mountProvider();
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith('user-1', true);

    await act(async () => { resolveLogout({ entitlements: { active: {} } }); });

    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-1', true));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith(null);
  });

  it('waits for a required RevenueCat logout before syncing a permanent account switch', async () => {
    mockUid = 'user-1';
    mockIsAnonymous = false;
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('previous-user');
    let resolveLogout!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.logOut.mockReturnValueOnce(new Promise((resolve) => { resolveLogout = resolve; }));
    await mountProvider();
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith('user-1', false);

    await act(async () => { resolveLogout({ entitlements: { active: {} } }); });

    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-1', false));
  });

  it('syncs PostHog identity even when RevenueCat identification fails', async () => {
    mockUid = 'user-1';
    mockIdentifyRevenueCatUser.mockRejectedValueOnce(new Error('temporary RevenueCat failure'));
    await mountProvider();

    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-1', false));
  });

  it('discards setup customer info read before the session changed', async () => {
    mockUid = 'anon-1';
    const staleInfo = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    let resolveSetup!: (info: typeof staleInfo) => void;
    mockPurchases.getCustomerInfo.mockReturnValueOnce(new Promise((resolve) => { resolveSetup = resolve; }));
    let resolveIdentify!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockIdentifyRevenueCatUser.mockReturnValueOnce(new Promise((resolve) => { resolveIdentify = resolve; }));
    const view = await mountProvider();

    mockUid = 'user-1';
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await act(async () => { resolveSetup(staleInfo); });
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    expect(context?.isPro).toBe(false);

    await act(async () => { resolveIdentify({ entitlements: { active: {} } }); });
    expect(context?.isPro).toBe(false);
  });

  it('logs RevenueCat out if sign-out lands during provider setup', async () => {
    mockUid = 'user-1';
    mockPurchases.isAnonymous.mockResolvedValue(false);
    const staleInfo = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    let resolveSetup!: (info: typeof staleInfo) => void;
    mockPurchases.getCustomerInfo.mockReturnValueOnce(new Promise((resolve) => { resolveSetup = resolve; }));
    const view = await mountProvider();
    mockUid = null;
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    await act(async () => { resolveSetup(staleInfo); });
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    expect(context?.isPro).toBe(false);
  });

  it('resets persisted identities before booting a signed-out session', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    await mountProvider();

    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith(null);
  });

  it('waits for auth bootstrap before logging out a persisted RevenueCat identity', async () => {
    mockIsLoading = true;
    mockPurchases.isAnonymous.mockResolvedValue(false);
    const view = await mountProvider();
    expect(mockPurchases.logOut).not.toHaveBeenCalled();
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith(null);

    mockUid = 'persisted-user';
    mockIsLoading = false;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('persisted-user'));
    expect(mockPurchases.logOut).not.toHaveBeenCalled();
  });

  it('reconciles a persisted RevenueCat identity before anonymous sync after bootstrap', async () => {
    mockIsLoading = true;
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('persisted-user');
    const view = await mountProvider();
    expect(mockPurchases.logOut).not.toHaveBeenCalled();
    expect(mockIdentifyRevenueCatUser).not.toHaveBeenCalled();

    mockUid = 'anon-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    mockSessionEpoch = 1;
    mockIsLoading = false;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-1'));
    expect(mockPurchases.logOut.mock.invocationCallOrder[0]).toBeLessThan(
      mockIdentifyRevenueCatUser.mock.invocationCallOrder[0],
    );
  });

  it('logs out a persisted RevenueCat identity when the initial customer-info read fails', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getCustomerInfo.mockRejectedValueOnce(new Error('customer info unavailable'));
    await mountProvider();

    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
  });

  it('waits for RevenueCat logout before restoring purchases for a new session', async () => {
    mockUid = 'anon-1';
    mockIsAnonymous = true;
    mockPurchases.isAnonymous.mockResolvedValue(false);
    const restoredInfo = { entitlements: { active: {} } };
    mockPurchases.restorePurchases.mockResolvedValue(restoredInfo);
    let resolveLogout!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.logOut.mockReturnValueOnce(new Promise((resolve) => { resolveLogout = resolve; }));
    await mountProvider();
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));

    let restore!: Promise<unknown>;
    await act(async () => { restore = context!.restorePurchases(); });
    expect(mockPurchases.restorePurchases).not.toHaveBeenCalled();

    await act(async () => {
      resolveLogout({ entitlements: { active: {} } });
      await restore;
    });
    expect(mockPurchases.logOut.mock.invocationCallOrder[0]).toBeLessThan(
      mockIdentifyRevenueCatUser.mock.invocationCallOrder[0],
    );
    expect(mockIdentifyRevenueCatUser.mock.invocationCallOrder[0]).toBeLessThan(
      mockPurchases.restorePurchases.mock.invocationCallOrder[0],
    );
  });

  it('logs out a persisted account before anonymous auth finishes bootstrapping', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    let resolveSetup!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.getCustomerInfo.mockReturnValueOnce(new Promise((resolve) => { resolveSetup = resolve; }));
    const view = await mountProvider();

    mockUid = 'anon-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await act(async () => { resolveSetup({ entitlements: { active: {} } }); });

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-1'));
    expect(mockPurchases.logOut.mock.invocationCallOrder[0]).toBeLessThan(
      mockIdentifyRevenueCatUser.mock.invocationCallOrder[0],
    );
  });

  it('rejects a customer-info refresh that returns after the session changes', async () => {
    mockUid = 'user-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    const staleInfo = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    let resolveRefresh!: (info: typeof staleInfo) => void;
    mockPurchases.getCustomerInfo.mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve; }));
    let result!: Promise<unknown>;
    await act(async () => { result = context!.refreshEntitlement().catch((error) => error); });

    mockUid = null;
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await act(async () => { resolveRefresh(staleInfo); });
    expect(await result).toBeInstanceOf(Error);
    expect(context?.isPro).toBe(false);
  });

  it('serializes a customer-info refresh ahead of a queued identity switch', async () => {
    mockUid = 'user-a';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-a'));
    const staleInfo = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    let resolveRefresh!: (info: typeof staleInfo) => void;
    mockPurchases.getCustomerInfo.mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve; }));
    let result!: Promise<unknown>;
    await act(async () => { result = context!.refreshCustomerInfo().catch((error) => error); });

    mockUid = 'user-b';
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(mockIdentifyRevenueCatUser).toHaveBeenCalledTimes(1);
    await act(async () => { resolveRefresh(staleInfo); });
    expect(await result).toBeInstanceOf(Error);
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-b'));
    expect(context?.isPro).toBe(false);
  });

  it('serializes rapid account switches and ignores stale identify results', async () => {
    mockUid = 'user-a';
    let resolveA!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockIdentifyRevenueCatUser.mockReturnValueOnce(new Promise((resolve) => { resolveA = resolve; }));
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-a'));
    mockSyncGoodPartsPostHogUser.mockClear();

    mockUid = 'user-b';
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(mockIdentifyRevenueCatUser).toHaveBeenCalledTimes(1);
    await act(async () => { resolveA({ entitlements: { active: {} } }); });
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-b'));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith('user-a', false);
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-b', false);
  });

  it('re-identifies A after an in-flight switch from A to B switches back to A', async () => {
    mockUid = 'user-a';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-a'));
    mockIdentifyRevenueCatUser.mockClear();
    let resolveB!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockIdentifyRevenueCatUser.mockImplementation((targetUid: string) => targetUid === 'user-b'
      ? new Promise((resolve) => { resolveB = resolve; })
      : Promise.resolve({ entitlements: { active: {} } }));

    mockUid = 'user-b';
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-b'));

    mockUid = 'user-a';
    mockSessionEpoch = 2;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(mockIdentifyRevenueCatUser).toHaveBeenCalledTimes(1);

    await act(async () => { resolveB({ entitlements: { active: {} } }); });
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenNthCalledWith(2, 'user-a'));
  });

  it('finishes a pending logout before logging the same uid back in', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('user-1');
    mockUid = 'user-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockIdentifyRevenueCatUser.mockClear();
    let resolveLogout!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.logOut.mockReturnValueOnce(new Promise((resolve) => { resolveLogout = resolve; }));

    mockUid = null;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    mockUid = 'user-1';
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(mockIdentifyRevenueCatUser).not.toHaveBeenCalled();

    await act(async () => { resolveLogout({ entitlements: { active: {} } }); });
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
  });

  it('does not alias prior PostHog history after reset fails', async () => {
    mockUid = 'user-1';
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('user-1');
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockSyncGoodPartsPostHogUser.mockClear();
    mockSyncGoodPartsPostHogUser.mockReturnValueOnce(false);
    mockUid = null;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    mockUid = 'anon-2';
    mockAliasPrevious = true;
    mockSyncGoodPartsPostHogUser.mockReturnValueOnce(true);
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('anon-2', false));
    expect(mockPurchases.logOut).toHaveBeenCalledTimes(1);

    mockUid = 'user-2';
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-2'));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-2', false);
  });

  it('re-identifies both SDKs when a claim switches to a different uid', async () => {
    mockUid = 'anon-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-1'));
    mockIdentifyRevenueCatUser.mockClear();
    mockSyncGoodPartsPostHogUser.mockClear();

    mockUid = 'user-1';
    mockAliasPrevious = true;
    await act(async () => {
      view.rerender(
        <RevenueCatProvider>
          <Probe />
        </RevenueCatProvider>,
      );
    });

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-1', true);
  });

  it('does not alias histories on a direct switch between permanent accounts', async () => {
    mockUid = 'user-a';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-a'));
    mockIdentifyRevenueCatUser.mockClear();
    mockSyncGoodPartsPostHogUser.mockClear();
    mockUid = 'user-b';

    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-b'));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-b', false);
  });

  it('logs RevenueCat out and resets PostHog when the uid disappears', async () => {
    mockUid = 'user-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockPurchases.logOut.mockClear();
    mockSyncGoodPartsPostHogUser.mockClear();

    mockUid = null;
    await act(async () => {
      view.rerender(
        <RevenueCatProvider>
          <Probe />
        </RevenueCatProvider>,
      );
    });

    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith(null);
  });

  it('waits for a pending identify before logging out and clears old entitlements immediately', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('user-1');
    mockUid = 'user-1';
    const activeInfo = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    let resolveIdentify!: (info: typeof activeInfo) => void;
    mockIdentifyRevenueCatUser.mockReturnValueOnce(new Promise((resolve) => { resolveIdentify = resolve; }));
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));

    mockUid = null;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(context?.isPro).toBe(false);
    expect(mockPurchases.logOut).not.toHaveBeenCalled();

    await act(async () => { resolveIdentify(activeInfo); });
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
  });

  it('retries a failed logout while keeping old entitlements hidden', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('user-1');
    mockUid = 'user-1';
    mockIdentifyRevenueCatUser.mockResolvedValue({
      entitlements: { active: { 'GoodParts Pro': { isActive: true } } },
    });
    mockPurchases.logOut.mockRejectedValueOnce(new Error('temporary logout failure'));
    const view = await mountProvider();
    await waitFor(() => expect(context?.isPro).toBe(true));
    mockUid = null;

    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(context?.isPro).toBe(false);
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(context?.isPro).toBe(false);
  });

  // GOO-1061: the native SDK rejects logOut for an anonymous customer (code 22). There is no
  // customer to log out, so the logout is complete; identify must still run, unreported.
  const anonymousLogoutError = () => Object.assign(
    new Error('LogOut was called but the current user is anonymous.'),
    { code: '22' },
  );

  it('treats an anonymous-customer logout refusal as a completed logout before identifying', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(true);
    mockPurchases.logOut.mockRejectedValue(anonymousLogoutError());
    mockUid = 'user-1';
    mockIsAnonymous = false;
    mockAliasPrevious = false;
    await mountProvider();

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    expect(mockPurchases.logOut).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1100)); });
    expect(mockPurchases.logOut).toHaveBeenCalledTimes(1);
  });

  it('lets a purchase proceed after an anonymous-customer logout refusal', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(true);
    mockPurchases.logOut.mockRejectedValue(anonymousLogoutError());
    const proInfo = { entitlements: { active: { 'GoodParts Pro': { isActive: true } } } };
    (Purchases as unknown as { purchasePackage: jest.Mock }).purchasePackage.mockResolvedValue({ customerInfo: proInfo });
    mockUid = 'user-1';
    await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));

    await act(async () => { await context!.purchasePackage({ identifier: '$rc_annual' } as never); });

    expect(context?.isPro).toBe(true);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('completes sign-out with fresh customer info when RevenueCat already holds an anonymous customer', async () => {
    mockUid = 'user-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockPurchases.logOut.mockClear();
    mockPurchases.logOut.mockRejectedValue(anonymousLogoutError());
    const anonymousInfo = { entitlements: { active: {} }, originalAppUserId: '$RCAnonymousID:fresh' };
    mockPurchases.getCustomerInfo.mockResolvedValue(anonymousInfo);

    mockUid = null;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    await waitFor(() => expect(context?.customerInfo).toBe(anonymousInfo));
    expect(mockPurchases.logOut).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('logs out an anonymous RevenueCat customer before identifying a permanent session that is not a claim', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(true);
    mockUid = 'user-1';
    mockIsAnonymous = false;
    mockAliasPrevious = false;
    await mountProvider();

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    expect(mockPurchases.logOut).toHaveBeenCalledTimes(1);
    expect(mockPurchases.logOut.mock.invocationCallOrder[0]).toBeLessThan(
      mockIdentifyRevenueCatUser.mock.invocationCallOrder[0],
    );
  });

  it('keeps an already identified RevenueCat customer when an anonymous session links in place', async () => {
    mockUid = 'user-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    mockPurchases.isAnonymous.mockResolvedValue(true);
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockPurchases.logOut.mockClear();

    mockIsAnonymous = false;
    mockAliasPrevious = false;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    expect(mockPurchases.logOut).not.toHaveBeenCalled();
    expect(mockIdentifyRevenueCatUser).toHaveBeenCalledTimes(1);
  });

  it('logs out the prior anonymous customer before identifying a new anonymous uid', async () => {
    mockUid = 'anon-a';
    mockIsAnonymous = true;
    mockPurchases.isAnonymous.mockResolvedValue(true);
    mockPurchases.getAppUserID.mockResolvedValue('$RCAnonymousID:previous');
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-a'));

    let resolveLogout!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.logOut.mockReturnValueOnce(new Promise((resolve) => { resolveLogout = resolve; }));
    mockUid = 'anon-b';
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));
    expect(mockIdentifyRevenueCatUser).not.toHaveBeenCalledWith('anon-b');
    await act(async () => { resolveLogout({ entitlements: { active: {} } }); });
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('anon-b'));
  });

  it('drops stale PostHog alias intent when an in-place link finishes during identification', async () => {
    mockUid = 'user-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    let resolveIdentify!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockIdentifyRevenueCatUser.mockReturnValueOnce(new Promise((resolve) => { resolveIdentify = resolve; }));
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockSyncGoodPartsPostHogUser.mockClear();

    mockIsAnonymous = false;
    mockAliasPrevious = false;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await act(async () => { resolveIdentify({ entitlements: { active: {} } }); });

    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-1', false));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith('user-1', true);
  });

  it('drops queued alias intent cleared before the PostHog sync runs', async () => {
    mockUid = 'user-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    let resolveIdentify!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockIdentifyRevenueCatUser.mockReturnValueOnce(new Promise((resolve) => { resolveIdentify = resolve; }));
    await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockSyncGoodPartsPostHogUser.mockClear();

    // Model the store transition landing before React runs the effect cleanup.
    mockIsAnonymous = false;
    mockAliasPrevious = false;
    await act(async () => { resolveIdentify({ entitlements: { active: {} } }); });

    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('user-1', false));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith('user-1', true);
  });

  it('does not log out an anonymous RevenueCat customer when the permanent session is a claim', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(true);
    mockUid = 'user-1';
    mockIsAnonymous = false;
    mockAliasPrevious = true;
    await mountProvider();

    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    expect(mockPurchases.logOut).not.toHaveBeenCalled();
  });

  it('resets PostHog after anonymous auth finishes loading', async () => {
    mockIsLoading = true;
    mockUid = 'anon-1';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    const view = await mountProvider();
    await waitFor(() => expect(context?.isReady).toBe(true));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith(null);

    mockIsLoading = false;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));

    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('anon-1', true));
    const resetAt = mockSyncGoodPartsPostHogUser.mock.invocationCallOrder.find((_, index) => (
      mockSyncGoodPartsPostHogUser.mock.calls[index][0] === null
    ));
    const aliasAt = mockSyncGoodPartsPostHogUser.mock.invocationCallOrder.find((_, index) => (
      mockSyncGoodPartsPostHogUser.mock.calls[index][0] === 'anon-1'
      && mockSyncGoodPartsPostHogUser.mock.calls[index][1] === true
    ));
    expect(resetAt).toBeLessThan(aliasAt!);
  });

  it('does not alias PostHog until a queued logout reset finishes', async () => {
    mockPurchases.isAnonymous.mockResolvedValue(false);
    mockPurchases.getAppUserID.mockResolvedValue('user-1');
    mockUid = 'user-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    mockSyncGoodPartsPostHogUser.mockClear();
    let resolveLogout!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.logOut.mockReturnValueOnce(new Promise((resolve) => { resolveLogout = resolve; }));

    mockUid = null;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await waitFor(() => expect(mockPurchases.logOut).toHaveBeenCalledTimes(1));

    mockUid = 'anon-2';
    mockIsAnonymous = true;
    mockAliasPrevious = true;
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    expect(mockSyncGoodPartsPostHogUser).not.toHaveBeenCalledWith('anon-2', true);

    await act(async () => { resolveLogout({ entitlements: { active: {} } }); });
    await waitFor(() => expect(mockSyncGoodPartsPostHogUser).toHaveBeenCalledWith('anon-2', true));
    const resetAt = mockSyncGoodPartsPostHogUser.mock.invocationCallOrder.find((_, index) => (
      mockSyncGoodPartsPostHogUser.mock.calls[index][0] === null
    ));
    const aliasAt = mockSyncGoodPartsPostHogUser.mock.invocationCallOrder.find((_, index) => (
      mockSyncGoodPartsPostHogUser.mock.calls[index][0] === 'anon-2'
    ));
    expect(resetAt).toBeLessThan(aliasAt!);
  });

  it('does not report a restore abandoned because the session changed', async () => {
    mockUid = 'user-1';
    const view = await mountProvider();
    await waitFor(() => expect(mockIdentifyRevenueCatUser).toHaveBeenCalledWith('user-1'));
    (Sentry.captureException as jest.Mock).mockClear();
    let resolveRestore!: (info: { entitlements: { active: Record<string, never> } }) => void;
    mockPurchases.restorePurchases.mockReturnValueOnce(new Promise((resolve) => { resolveRestore = resolve; }));
    let restore!: Promise<unknown>;
    await act(async () => { restore = context!.restorePurchases().catch((error) => error); });

    mockUid = 'user-2';
    mockSessionEpoch = 1;
    await act(async () => view.rerender(<RevenueCatProvider><Probe /></RevenueCatProvider>));
    await act(async () => { resolveRestore({ entitlements: { active: {} } }); });

    expect(await restore).toBeInstanceOf(Error);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
