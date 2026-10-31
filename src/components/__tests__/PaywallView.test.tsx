import React from 'react';
import { Alert, Linking } from 'react-native';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';

import { LINK_FAILED, PURCHASE_FAILED, PaywallView, RESTORE_FAILED, RESTORE_NONE } from '../PaywallView';
import { PLANS_UNAVAILABLE_NETWORK, PLANS_UNAVAILABLE_STORE, PLANS_UNAVAILABLE_UNKNOWN } from '../paywallCopy';
import { useRevenueCat } from '../../revenuecat/provider';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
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
const mockOpenBrowser = WebBrowser.openBrowserAsync as jest.Mock;

const PRIVACY_URL = 'https://goodparts.ai/privacy';
const TERMS_URL = 'https://feelingmindful.com/apps/good-parts/terms';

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
let openURLSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  openURLSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  mockOpenBrowser.mockResolvedValue({ type: 'cancel' });
});

afterEach(() => {
  alertSpy.mockRestore();
  openURLSpy.mockRestore();
});

async function pressAsync(node: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    await fireEvent.press(node);
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// A macrotask, so every promise continuation queued before it has run.
const flushAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('PaywallView', () => {
  it('shows skeleton plan cards, not a spinner, while offerings load', async () => {
    setRevenueCat({ isReady: false, offerings: null });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('shows a failed purchase inline, under the plans', async () => {
    setRevenueCat({ purchasePackage: jest.fn().mockRejectedValue(new Error('store down')) });
    const onDismiss = jest.fn();
    await render(<PaywallView source="trial_gate" onDismiss={onDismiss} />);
    await pressAsync(screen.getByRole('button', { name: /Subscribe|Monthly/ }));
    expect(screen.getByText(PURCHASE_FAILED)).toBeTruthy();
    expect(onDismiss).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('stays quiet when the user cancels the purchase sheet', async () => {
    setRevenueCat({ purchasePackage: jest.fn().mockRejectedValue({ userCancelled: true }) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByRole('button', { name: /Subscribe|Monthly/ }));
    expect(screen.queryByText(PURCHASE_FAILED)).toBeNull();
  });

  it('dismisses after a successful purchase', async () => {
    setRevenueCat();
    const onDismiss = jest.fn();
    await render(<PaywallView source="trial_gate" onDismiss={onDismiss} />);
    await pressAsync(screen.getByRole('button', { name: /Subscribe|Monthly/ }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('says inline when restore finds nothing', async () => {
    setRevenueCat();
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Restore'));
    expect(screen.getByText(RESTORE_NONE)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('shows a failed restore inline', async () => {
    setRevenueCat({ restorePurchases: jest.fn().mockRejectedValue(new Error('nope')) });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Restore'));
    expect(screen.getByText(RESTORE_FAILED)).toBeTruthy();
  });

  it('dismisses when restore finds the entitlement', async () => {
    setRevenueCat({ restorePurchases: jest.fn().mockResolvedValue({ entitlements: { active: { pro: {} } } }) });
    const onDismiss = jest.fn();
    await render(<PaywallView source="trial_gate" onDismiss={onDismiss} />);
    await pressAsync(screen.getByText('Restore'));
    expect(onDismiss).toHaveBeenCalled();
  });

  // GOO-587: Apple's review devices refused Linking.openURL for these pages, and
  // Guideline 3.1.2 needs them to open. The in-app browser does not depend on another app.
  it.each([
    ['Privacy Policy', PRIVACY_URL],
    ['Terms of Use', TERMS_URL],
  ])('opens %s in the in-app browser', async (label, url) => {
    setRevenueCat();
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText(label));
    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledWith(url));
    expect(openURLSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(LINK_FAILED)).toBeNull();
  });

  it('falls back to the system browser when the in-app browser cannot open', async () => {
    setRevenueCat();
    mockOpenBrowser.mockRejectedValue(new Error('No matching browser activity found'));
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Privacy Policy'));
    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(PRIVACY_URL));
    expect(screen.queryByText(LINK_FAILED)).toBeNull();
  });

  it('shows a link that neither browser can open inline, under the links', async () => {
    setRevenueCat();
    mockOpenBrowser.mockRejectedValue(new Error('unavailable'));
    openURLSpy.mockRejectedValue(new Error('no handler'));
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Terms of Use'));
    expect(await screen.findByText(LINK_FAILED)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('clears the link message when a later tap opens the page', async () => {
    setRevenueCat();
    mockOpenBrowser.mockRejectedValue(new Error('unavailable'));
    openURLSpy.mockRejectedValue(new Error('no handler'));
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Terms of Use'));
    expect(await screen.findByText(LINK_FAILED)).toBeTruthy();

    mockOpenBrowser.mockResolvedValue({ type: 'cancel' });
    await pressAsync(screen.getByText('Terms of Use'));

    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(LINK_FAILED)).toBeNull());
  });

  // The Privacy tap's system fallback settles only after a Terms tap has started. On iOS the
  // Terms browser's promise stays pending until it is dismissed, so the guard has to be about
  // which tap came last, not which one finished first.
  it.each([
    ['still open', () => new Promise<never>(() => {})],
    ['already closed', () => Promise.resolve({ type: 'cancel' })],
  ])('ignores a Privacy failure that lands after a later Terms tap whose browser is %s', async (_state, termsBrowser) => {
    setRevenueCat();
    const privacySystem = deferred<void>();
    mockOpenBrowser.mockRejectedValueOnce(new Error('unavailable')).mockImplementationOnce(termsBrowser);
    openURLSpy.mockReturnValueOnce(privacySystem.promise);
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);

    await pressAsync(screen.getByText('Privacy Policy'));
    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(PRIVACY_URL));
    await pressAsync(screen.getByText('Terms of Use'));
    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledWith(TERMS_URL));

    await act(async () => {
      privacySystem.reject(new Error('no handler'));
      await flushAsync();
    });

    expect(screen.queryByText(LINK_FAILED)).toBeNull();
  });

  it('offers Try Again when plans could not be loaded', async () => {
    const rc = setRevenueCat({ offerings: [], productsUnavailable: true });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    await pressAsync(screen.getByText('Try Again'));
    expect(rc.retryLoadProducts).toHaveBeenCalled();
  });

  it.each([
    ['network', PLANS_UNAVAILABLE_NETWORK],
    ['store', PLANS_UNAVAILABLE_STORE],
    ['unknown', PLANS_UNAVAILABLE_UNKNOWN],
  ])('explains a %s failure and still offers Try Again', async (reason, copy) => {
    const rc = setRevenueCat({ offerings: [], productsUnavailable: true, productsUnavailableReason: reason });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    expect(screen.getByText(copy)).toBeTruthy();
    await pressAsync(screen.getByText('Try Again'));
    expect(rc.retryLoadProducts).toHaveBeenCalledTimes(1);
  });

  it('does not tell the user to check their connection when the store has nothing to sell', async () => {
    setRevenueCat({ offerings: [], productsUnavailable: true, productsUnavailableReason: 'store' });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    expect(screen.queryByText(/connection/i)).toBeNull();
  });

  it('asks the provider to reload unavailable plans once, when it opens', async () => {
    const rc = setRevenueCat({ offerings: [], productsUnavailable: true, productsUnavailableReason: 'store' });
    await render(<PaywallView source="trial_gate" onDismiss={jest.fn()} />);
    expect(rc.loadProductsIfUnavailable).toHaveBeenCalledTimes(1);
    expect(rc.retryLoadProducts).not.toHaveBeenCalled();
  });
});
