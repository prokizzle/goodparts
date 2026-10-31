import React from 'react';
import { render, screen, within } from '@testing-library/react-native';

import { PaywallView } from '../PaywallView';
import { PRO_FEATURES } from '../paywallCopy';
import { REVEAL_QUESTION_LEAD, REVEAL_STAYS_READABLE } from '../paywall/trialRevealCopy';
import { useRevenueCat } from '../../revenuecat/provider';
import type { TrialReveal } from '../../services/trialReveal';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
// The SDK does not load under jest; no trial is offered unless a test says so (goodparts-7sf).
jest.mock('../../revenuecat/useAnnualTrialOffer', () => ({ useAnnualTrialOffer: () => null }));
jest.mock('../../revenuecat/provider', () => ({ useRevenueCat: jest.fn() }));
jest.mock('../../revenuecat/config', () => ({ ENTITLEMENT_ID: 'pro' }));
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

const QUESTION = 'What is the Planner protecting you from?';

function eligible(over: Partial<Extract<TrialReveal, { kind: 'eligible' }>> = {}): TrialReveal {
  return {
    kind: 'eligible',
    partNames: ['The Planner', 'The Quiet One'],
    openQuestion: QUESTION,
    systemHint: false,
    staysReadable: true,
    trialMoment: 'exhausted',
    ...over,
  };
}

beforeEach(() => {
  (useRevenueCat as unknown as jest.Mock).mockReturnValue({
    offerings: [
      {
        identifier: 'monthly',
        packageType: 'MONTHLY',
        product: { priceString: '$4.99', subscriptionPeriod: 'P1M', pricePerMonthString: '$4.99' },
      },
    ],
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

describe('PaywallView trial reveal', () => {
  it('leads a trial-ending opening with two parts and the open question, then today\'s offer', async () => {
    await render(<PaywallView source="trial_gate" reveal={eligible()} onDismiss={jest.fn()} />);
    const block = screen.getByTestId('paywall-reveal');
    expect(within(block).getByText("You've met The Planner and The Quiet One.")).toBeTruthy();
    expect(within(block).getByText(REVEAL_QUESTION_LEAD)).toBeTruthy();
    expect(within(block).getByText(QUESTION)).toBeTruthy();
    expect(within(block).getByText(REVEAL_STAYS_READABLE)).toBeTruthy();
    // The offer follows, unchanged.
    expect(screen.getByText('Unlimited entries. Keep meeting the parts of you that show up.')).toBeTruthy();
    for (const feature of PRO_FEATURES) expect(screen.getByText(feature)).toBeTruthy();
  });

  it('reads as one group, before the plans, with nothing in it to tap', async () => {
    await render(<PaywallView source="trial_gate" reveal={eligible()} onDismiss={jest.fn()} />);
    const block = screen.getByTestId('paywall-reveal');
    expect(block.props.accessible).toBe(true);
    expect(block.props.accessibilityLabel).toBe(
      `You've met The Planner and The Quiet One. ${REVEAL_QUESTION_LEAD} ${QUESTION} ${REVEAL_STAYS_READABLE}`,
    );
    expect(within(block).queryAllByRole('button')).toHaveLength(0);
  });

  it('names three parts with no question line when there is no open question', async () => {
    await render(
      <PaywallView
        source="trial_gate"
        reveal={eligible({ partNames: ['The Planner', 'The Quiet One', 'The Critic'], openQuestion: null })}
        onDismiss={jest.fn()}
      />,
    );
    const block = screen.getByTestId('paywall-reveal');
    expect(within(block).getByText("You've met The Planner, The Quiet One and The Critic.")).toBeTruthy();
    expect(within(block).queryByText(REVEAL_QUESTION_LEAD)).toBeNull();
  });

  it('drops the stays-readable line when the reveal cannot claim it', async () => {
    await render(<PaywallView source="trial_gate" reveal={eligible({ staysReadable: false })} onDismiss={jest.fn()} />);
    expect(screen.queryByText(REVEAL_STAYS_READABLE)).toBeNull();
  });

  it.each([
    ['a generic reveal', { kind: 'generic', trialMoment: 'exhausted' } as TrialReveal],
    ['no reveal', null],
    ['an absent reveal', undefined],
  ])('falls back to today\'s screen for %s, with no empty slot', async (_label, reveal) => {
    await render(<PaywallView source="trial_gate" reveal={reveal} onDismiss={jest.fn()} />);
    expect(screen.queryByTestId('paywall-reveal')).toBeNull();
    expect(screen.queryByText(REVEAL_QUESTION_LEAD)).toBeNull();
    expect(screen.getByText('Unlimited entries. Keep meeting the parts of you that show up.')).toBeTruthy();
  });

  it.each(['settings', 'upgrade_button'] as const)('keeps the %s opening exactly as today', async (source) => {
    await render(<PaywallView source={source} reveal={eligible()} onDismiss={jest.fn()} />);
    expect(screen.queryByTestId('paywall-reveal')).toBeNull();
    expect(screen.queryByText("You've met The Planner and The Quiet One.")).toBeNull();
  });
});
