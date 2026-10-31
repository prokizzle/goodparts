import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { PaywallView } from '../PaywallView';
import { useRevenueCat } from '../../revenuecat/provider';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
const mockViewed = jest.fn();
const mockStarted = jest.fn();
const mockCompleted = jest.fn();
const mockRestored = jest.fn();
jest.mock('../../services/funnelMetrics', () => ({
  trackPaywallViewed: (source: string) => mockViewed(source),
  trackPurchaseStarted: (id: string | null) => mockStarted(id),
  trackPurchaseCompleted: (id: string | null) => mockCompleted(id),
  trackPurchaseRestored: (id: string | null) => mockRestored(id),
}));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
// The SDK does not load under jest; no trial is offered unless a test says so (goodparts-7sf).
jest.mock('../../revenuecat/useAnnualTrialOffer', () => ({ useAnnualTrialOffer: () => null }));
jest.mock('../../revenuecat/provider', () => ({ useRevenueCat: jest.fn() }));
jest.mock('../../revenuecat/config', () => ({ ENTITLEMENT_ID: 'pro' }));
jest.mock('../../revenuecat/errors', () => ({
  isPurchaseUserCancelled: (e: { userCancelled?: boolean }) => e?.userCancelled === true,
}));
jest.mock('../../revenuecat/storeCopy', () => ({ paywallBillingTerms: () => 'Billing terms' }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../design-tokens/typography');
  const colors = {
    background: '#f4f1ec',
    surface: '#e3ddd4',
    surfaceCard: '#fff',
    hairline: '#eee',
    primary: '#3f5038',
    accent: '#c4956a',
    textPrimary: '#222',
    textSecondary: '#555',
    textMuted: '#999',
    textOnPrimary: '#fff',
    errorText: '#a33',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});

const mockRevenueCat = useRevenueCat as unknown as jest.Mock;

const ANNUAL = 'com.feelingmindful.goodparts.annual';
const annual = {
  identifier: '$rc_annual',
  packageType: 'ANNUAL',
  product: { identifier: ANNUAL, priceString: '$39.99', subscriptionPeriod: 'P1Y', pricePerMonthString: '$3.33' },
};
const entitled = { entitlements: { active: { pro: { productIdentifier: ANNUAL } } } };

/** A store purchase: it reaches the store (the provider's callback), then settles with `outcome`. */
function storePurchase(outcome: () => Promise<unknown>) {
  return jest.fn(async (_item: unknown, onReachStore?: () => void) => {
    onReachStore?.();
    return outcome();
  });
}

function setRevenueCat(over: Record<string, unknown> = {}) {
  const value = {
    offerings: [annual],
    purchasePackage: storePurchase(async () => entitled),
    purchaseProduct: storePurchase(async () => entitled),
    activeProducts: [],
    restorePurchases: jest.fn().mockResolvedValue({ entitlements: { active: {} } }),
    isReady: true,
    error: null,
    productsUnavailable: false,
    productsUnavailableReason: null,
    retryLoadProducts: jest.fn(),
    loadProductsIfUnavailable: jest.fn(),
    ...over,
  };
  mockRevenueCat.mockReturnValue(value);
  return value;
}

async function pressAsync(node: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    await fireEvent.press(node);
  });
}

const plan = () => screen.getByRole('button', { name: /Subscribe|Annual|Yearly/ });

beforeEach(() => {
  jest.clearAllMocks();
});

describe('PaywallView funnel events (GOO-776)', () => {
  it('counts one paywall_viewed per showing, with its source, however often it re-renders', async () => {
    setRevenueCat();
    const view = await render(<PaywallView source="settings" onDismiss={jest.fn()} />);
    await view.rerender(<PaywallView source="settings" onDismiss={jest.fn()} />);
    expect(mockViewed.mock.calls).toEqual([['settings']]);

    await view.unmount();
    await render(<PaywallView source="upgrade_button" onDismiss={jest.fn()} />);
    expect(mockViewed.mock.calls).toEqual([['settings'], ['upgrade_button']]);
  });

  it('counts purchase_started, then purchase_completed once the entitlement is live', async () => {
    setRevenueCat();
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(plan());
    expect(mockStarted).toHaveBeenCalledWith(ANNUAL);
    expect(mockCompleted).toHaveBeenCalledWith(ANNUAL);
    expect(mockStarted.mock.invocationCallOrder[0]).toBeLessThan(mockCompleted.mock.invocationCallOrder[0]);
  });

  it('reads a bare store product the same way', async () => {
    setRevenueCat({ offerings: [], activeProducts: [{ ...annual.product, identifier: ANNUAL }] });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(plan());
    expect(mockStarted).toHaveBeenCalledWith(ANNUAL);
    expect(mockCompleted).toHaveBeenCalledWith(ANNUAL);
  });

  it('counts no completion when the purchase resolves without the entitlement', async () => {
    setRevenueCat({ purchasePackage: storePurchase(async () => ({ entitlements: { active: {} } })) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(plan());
    expect(mockStarted).toHaveBeenCalledTimes(1);
    expect(mockCompleted).not.toHaveBeenCalled();
  });

  it('counts no completion on a cancel', async () => {
    setRevenueCat({ purchasePackage: storePurchase(() => Promise.reject({ userCancelled: true })) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(plan());
    expect(mockStarted).toHaveBeenCalledTimes(1);
    expect(mockCompleted).not.toHaveBeenCalled();
  });

  it('counts no completion on an error, and a retry is a second start', async () => {
    setRevenueCat({ purchasePackage: storePurchase(() => Promise.reject(new Error('store down'))) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(plan());
    await pressAsync(plan());
    expect(mockStarted).toHaveBeenCalledTimes(2);
    expect(mockCompleted).not.toHaveBeenCalled();
  });

  it('counts no start when the provider refuses the purchase before it reaches the store', async () => {
    setRevenueCat({ purchasePackage: jest.fn().mockRejectedValue(new Error('Purchases are unavailable right now.')) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(plan());
    expect(mockStarted).not.toHaveBeenCalled();
    expect(mockCompleted).not.toHaveBeenCalled();
  });

  it('counts purchase_restored only when the restore brings the entitlement back', async () => {
    const rc = setRevenueCat();
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Restore'));
    expect(mockRestored).not.toHaveBeenCalled();

    rc.restorePurchases.mockResolvedValue(entitled);
    await pressAsync(screen.getByText('Restore'));
    expect(mockRestored.mock.calls).toEqual([[ANNUAL]]);
  });

  it('runs one restore and counts one purchase_restored for a double tap', async () => {
    let finish: (info: typeof entitled) => void = () => {};
    const rc = setRevenueCat({
      restorePurchases: jest.fn(() => new Promise((resolve) => { finish = resolve; })),
    });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await act(async () => {
      fireEvent.press(screen.getByText('Restore'));
      fireEvent.press(screen.getByText('Restore'));
    });
    await act(async () => finish(entitled));

    expect(rc.restorePurchases).toHaveBeenCalledTimes(1);
    expect(mockRestored.mock.calls).toEqual([[ANNUAL]]);
  });

  it('counts no restore when the restore fails', async () => {
    setRevenueCat({ restorePurchases: jest.fn().mockRejectedValue(new Error('offline')) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Restore'));
    expect(mockRestored).not.toHaveBeenCalled();
  });
});
