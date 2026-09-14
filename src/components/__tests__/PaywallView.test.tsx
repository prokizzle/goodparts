import React from 'react';
import { Alert, Linking } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { LINK_FAILED, PURCHASE_FAILED, PaywallView, RESTORE_FAILED, RESTORE_NONE } from '../PaywallView';
import { PLANS_UNAVAILABLE_NETWORK, PLANS_UNAVAILABLE_STORE, PLANS_UNAVAILABLE_UNKNOWN } from '../paywallCopy';
import { useRevenueCat } from '../../revenuecat/provider';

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

const monthly = {
  identifier: 'monthly',
  packageType: 'MONTHLY',
  product: { priceString: '$4.99', subscriptionPeriod: 'P1M', pricePerMonthString: '$4.99' },
};

function setRevenueCat(over: Record<string, unknown> = {}) {
  const value = {
    offerings: [monthly],
    purchasePackage: jest.fn().mockResolvedValue(undefined),
    purchaseProduct: jest.fn().mockResolvedValue(undefined),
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

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

async function pressAsync(node: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    await fireEvent.press(node);
  });
}

describe('PaywallView', () => {
  it('shows skeleton plan cards, not a spinner, while offerings load', async () => {
    setRevenueCat({ isReady: false, offerings: null });
    await render(<PaywallView onDismiss={jest.fn()} />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('shows a failed purchase inline, under the plans', async () => {
    setRevenueCat({ purchasePackage: jest.fn().mockRejectedValue(new Error('store down')) });
    const onDismiss = jest.fn();
    await render(<PaywallView onDismiss={onDismiss} />);
    await pressAsync(screen.getByRole('button', { name: /Subscribe|Monthly/ }));
    expect(screen.getByText(PURCHASE_FAILED)).toBeTruthy();
    expect(onDismiss).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('stays quiet when the user cancels the purchase sheet', async () => {
    setRevenueCat({ purchasePackage: jest.fn().mockRejectedValue({ userCancelled: true }) });
    await render(<PaywallView onDismiss={jest.fn()} />);
    await pressAsync(screen.getByRole('button', { name: /Subscribe|Monthly/ }));
    expect(screen.queryByText(PURCHASE_FAILED)).toBeNull();
  });

  it('dismisses after a successful purchase', async () => {
    setRevenueCat();
    const onDismiss = jest.fn();
    await render(<PaywallView onDismiss={onDismiss} />);
    await pressAsync(screen.getByRole('button', { name: /Subscribe|Monthly/ }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('says inline when restore finds nothing', async () => {
    setRevenueCat();
    await render(<PaywallView onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Restore'));
    expect(screen.getByText(RESTORE_NONE)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('shows a failed restore inline', async () => {
    setRevenueCat({ restorePurchases: jest.fn().mockRejectedValue(new Error('nope')) });
    await render(<PaywallView onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Restore'));
    expect(screen.getByText(RESTORE_FAILED)).toBeTruthy();
  });

  it('dismisses when restore finds the entitlement', async () => {
    setRevenueCat({ restorePurchases: jest.fn().mockResolvedValue({ entitlements: { active: { pro: {} } } }) });
    const onDismiss = jest.fn();
    await render(<PaywallView onDismiss={onDismiss} />);
    await pressAsync(screen.getByText('Restore'));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('shows a link that fails to open inline, under the links', async () => {
    setRevenueCat();
    const openSpy = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));
    await render(<PaywallView onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Privacy Policy'));
    expect(screen.getByText(LINK_FAILED)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('offers Try Again when plans could not be loaded', async () => {
    const rc = setRevenueCat({ offerings: [], productsUnavailable: true });
    await render(<PaywallView onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Try Again'));
    expect(rc.retryLoadProducts).toHaveBeenCalled();
  });

  it.each([
    ['network', PLANS_UNAVAILABLE_NETWORK],
    ['store', PLANS_UNAVAILABLE_STORE],
    ['unknown', PLANS_UNAVAILABLE_UNKNOWN],
  ])('explains a %s failure and still offers Try Again', async (reason, copy) => {
    const rc = setRevenueCat({ offerings: [], productsUnavailable: true, productsUnavailableReason: reason });
    await render(<PaywallView onDismiss={jest.fn()} />);
    expect(screen.getByText(copy)).toBeTruthy();
    await pressAsync(screen.getByText('Try Again'));
    expect(rc.retryLoadProducts).toHaveBeenCalledTimes(1);
  });

  it('does not tell the user to check their connection when the store has nothing to sell', async () => {
    setRevenueCat({ offerings: [], productsUnavailable: true, productsUnavailableReason: 'store' });
    await render(<PaywallView onDismiss={jest.fn()} />);
    expect(screen.queryByText(/connection/i)).toBeNull();
  });

  it('asks the provider to reload unavailable plans once, when it opens', async () => {
    const rc = setRevenueCat({ offerings: [], productsUnavailable: true, productsUnavailableReason: 'store' });
    await render(<PaywallView onDismiss={jest.fn()} />);
    expect(rc.loadProductsIfUnavailable).toHaveBeenCalledTimes(1);
    expect(rc.retryLoadProducts).not.toHaveBeenCalled();
  });
});
