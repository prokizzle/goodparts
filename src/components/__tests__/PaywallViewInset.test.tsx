import { Platform, StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { PaywallView } from '../PaywallView';
import type { ModalPresentation } from '../primitives/modalTopInset';
import { useRevenueCat } from '../../revenuecat/provider';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../revenuecat/useAnnualTrialOffer', () => ({ useAnnualTrialOffer: () => null }));
jest.mock('../../revenuecat/provider', () => ({ useRevenueCat: jest.fn() }));
jest.mock('../../revenuecat/config', () => ({ ENTITLEMENT_ID: 'pro' }));
jest.mock('../../revenuecat/errors', () => ({ isPurchaseUserCancelled: () => false }));
jest.mock('../../revenuecat/storeCopy', () => ({ paywallBillingTerms: () => 'Billing terms' }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});

(useRevenueCat as unknown as jest.Mock).mockReturnValue({
  offerings: [],
  purchasePackage: jest.fn(),
  purchaseProduct: jest.fn(),
  activeProducts: [],
  restorePurchases: jest.fn(),
  isReady: false,
  error: null,
  productsUnavailable: false,
  productsUnavailableReason: null,
  retryLoadProducts: jest.fn(),
  loadProductsIfUnavailable: jest.fn(),
});

/** The spacer above the header: the root's first child, where Close sits in the header. */
async function topSpacer(presentation?: ModalPresentation) {
  await render(<PaywallView source="settings" onDismiss={jest.fn()} presentation={presentation} />);
  const root = screen.getByLabelText('Close paywall').parent!.parent!;
  const spacer = root.children[0] as { props: Record<string, unknown> };
  return StyleSheet.flatten(spacer.props.style as never);
}

afterEach(() => jest.restoreAllMocks());

// goodparts-acg: Settings presents the paywall as a pageSheet, the recording flow full screen.
describe('PaywallView top inset', () => {
  it('adds no window inset in an iOS page sheet (opened from Settings)', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect((await topSpacer('pageSheet')).height).toBe(0);
  });

  it('adds the window inset when iOS presents it full screen, the default', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect((await topSpacer()).height).toBe(59);
  });

  it('adds the window inset on Android, where a page sheet is full screen', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    expect((await topSpacer('pageSheet')).height).toBe(59);
  });
});
