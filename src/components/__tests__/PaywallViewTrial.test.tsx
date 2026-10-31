import React from 'react';
import { Platform } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { PaywallView } from '../PaywallView';
import { useRevenueCat } from '../../revenuecat/provider';
import { useAnnualTrialOffer } from '../../revenuecat/useAnnualTrialOffer';
import { IOS_PRODUCT_IDS } from '../../revenuecat/productIds';
import { PAYWALL_SUBHEADLINE, TRIAL_SUBHEADLINE } from '../paywall/trialOfferCopy';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../revenuecat/provider', () => ({ useRevenueCat: jest.fn() }));
jest.mock('../../revenuecat/useAnnualTrialOffer', () => ({ useAnnualTrialOffer: jest.fn() }));
jest.mock('../../revenuecat/config', () => ({ ENTITLEMENT_ID: 'pro' }));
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
const mockTrialOffer = useAnnualTrialOffer as jest.Mock;

const monthly = {
  identifier: 'monthly',
  packageType: 'MONTHLY',
  product: { identifier: IOS_PRODUCT_IDS.monthly, priceString: '$4.99', subscriptionPeriod: 'P1M', pricePerMonthString: '$4.99' },
};
const annual = {
  identifier: 'annual',
  packageType: 'ANNUAL',
  product: { identifier: IOS_PRODUCT_IDS.annual, priceString: '$34.99', subscriptionPeriod: 'P1Y', pricePerMonthString: '$2.92' },
};
const OFFER = { productIdentifier: IOS_PRODUCT_IDS.annual, priceString: '$34.99' };

beforeEach(() => {
  jest.clearAllMocks();
  mockRevenueCat.mockReturnValue({
    offerings: [monthly, annual],
    purchasePackage: jest.fn(),
    purchaseProduct: jest.fn(),
    activeProducts: [],
    restorePurchases: jest.fn(),
    isReady: true,
    error: null,
    productsUnavailable: false,
    productsUnavailableReason: null,
    retryLoadProducts: jest.fn(),
    loadProductsIfUnavailable: jest.fn(),
  });
});

describe('PaywallView with the iOS annual trial (goodparts-7sf)', () => {
  it('offers the trial on Annual only: subheadline, plan line, CTA and the 3.1.2 terms', async () => {
    mockTrialOffer.mockReturnValue(OFFER);
    await render(<PaywallView onDismiss={jest.fn()} source="trial_gate" />);
    expect(mockTrialOffer).toHaveBeenCalledWith(Platform.OS, [monthly.product, annual.product]);
    expect(screen.getByText(TRIAL_SUBHEADLINE)).toBeTruthy();
    expect(screen.getByText('3-day free trial, then $34.99/year')).toBeTruthy();
    expect(screen.getAllByText('Start free trial')).toHaveLength(1);
    expect(screen.getAllByText('Subscribe')).toHaveLength(1);
    expect(screen.getByText(/^The 3-day free trial is on the Annual plan only\./)).toBeTruthy();
  });

  it("shows today's paywall when no trial is offered", async () => {
    mockTrialOffer.mockReturnValue(null);
    await render(<PaywallView onDismiss={jest.fn()} source="trial_gate" />);
    expect(screen.getByText(PAYWALL_SUBHEADLINE)).toBeTruthy();
    expect(screen.queryByText(/free trial/)).toBeNull();
    expect(screen.getAllByText('Subscribe')).toHaveLength(2);
  });

  it('checks the active products when there are no offerings', async () => {
    mockTrialOffer.mockReturnValue(null);
    mockRevenueCat.mockReturnValue({ ...mockRevenueCat(), offerings: null, activeProducts: [annual.product] });
    await render(<PaywallView onDismiss={jest.fn()} source="settings" />);
    expect(mockTrialOffer).toHaveBeenCalledWith(Platform.OS, [annual.product]);
  });
});
