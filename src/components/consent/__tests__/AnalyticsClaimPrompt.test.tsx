import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AnalyticsClaimPrompt } from '../AnalyticsClaimPrompt';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
import {
  analyticsClaimAskFor,
  analyticsRegrantAskFor,
  grantAnalyticsConsent,
  markAnalyticsClaimAsked,
  revokeAnalyticsConsent,
} from '../../../services/analyticsConsentActions';
import { hasCompletedOnboarding } from '../../../services/onboardingState';

let mockLedgerListeners: (() => void)[] = [];
jest.mock('../../../services/analyticsConsent', () => ({
  onAnalyticsLedgerApplied: (listener: () => void) => {
    mockLedgerListeners.push(listener);
    return () => {
      mockLedgerListeners = mockLedgerListeners.filter((l) => l !== listener);
    };
  },
}));
jest.mock('../../../services/analyticsConsentActions', () => ({
  analyticsClaimAskFor: jest.fn(),
  analyticsRegrantAskFor: jest.fn(),
  grantAnalyticsConsent: jest.fn(),
  markAnalyticsClaimAsked: jest.fn(),
  revokeAnalyticsConsent: jest.fn(),
}));
jest.mock('../../../services/onboardingState', () => ({ hasCompletedOnboarding: jest.fn() }));
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: () => () => {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = '44444444-4444-4444-8444-444444444444';
const mockAskFor = analyticsClaimAskFor as jest.Mock;
const mockRegrantFor = analyticsRegrantAskFor as jest.Mock;
const mockGrant = grantAnalyticsConsent as jest.Mock;
const mockMark = markAnalyticsClaimAsked as jest.Mock;
const mockRevoke = revokeAnalyticsConsent as jest.Mock;
const mockOnboarded = hasCompletedOnboarding as jest.Mock;
const disclosure = () => screen.queryByText(ANALYTICS_DISCLOSURE_TEXT);
const ledgerAnswered = () =>
  act(async () => {
    for (const listener of mockLedgerListeners) listener();
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockLedgerListeners = [];
  mockAskFor.mockResolvedValue(null);
  mockRegrantFor.mockResolvedValue(null);
  mockOnboarded.mockResolvedValue(true);
  mockGrant.mockResolvedValue(true);
  mockMark.mockResolvedValue(undefined);
  mockRevoke.mockResolvedValue(true);
});

describe('AnalyticsClaimPrompt', () => {
  it('asks nothing while no claim carried a grant in', async () => {
    await render(<AnalyticsClaimPrompt />);
    await ledgerAnswered();
    expect(disclosure()).toBeNull();
  });

  it('asks once the ledger shows a carried grant, and makes a Not now stick for the account', async () => {
    await render(<AnalyticsClaimPrompt />);
    mockAskFor.mockResolvedValue(UID);
    await ledgerAnswered();
    await waitFor(() => expect(disclosure()).toBeTruthy());

    // The revoke waits on the network; the sheet does not wait for it.
    mockRevoke.mockImplementationOnce(() => new Promise(() => {}));
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(disclosure()).toBeNull());
    expect(mockMark).toHaveBeenCalledWith(UID);
    // Recorded in the ledger, so no other device or reinstall asks the account again.
    expect(mockRevoke).toHaveBeenCalledWith(UID);
    expect(mockMark.mock.invocationCallOrder[0]).toBeLessThan(mockRevoke.mock.invocationCallOrder[0]);
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('records the account\'s own grant on Allow, after remembering the ask', async () => {
    mockAskFor.mockResolvedValue(UID);
    await render(<AnalyticsClaimPrompt />);
    await waitFor(() => expect(disclosure()).toBeTruthy());

    await fireEvent.press(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(disclosure()).toBeNull());
    expect(mockGrant).toHaveBeenCalledWith(UID, 'app_settings');
    expect(mockMark.mock.invocationCallOrder[0]).toBeLessThan(mockGrant.mock.invocationCallOrder[0]);
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('asks only one sheet at a time', async () => {
    mockAskFor.mockResolvedValue(UID);
    await render(<AnalyticsClaimPrompt />);
    await waitFor(() => expect(disclosure()).toBeTruthy());
    mockAskFor.mockClear();
    await ledgerAnswered();
    expect(mockAskFor).not.toHaveBeenCalled();
  });

  it('never asks during onboarding, or when that cannot be read', async () => {
    mockAskFor.mockResolvedValue(UID);
    mockOnboarded.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('disk'));
    await render(<AnalyticsClaimPrompt />);
    await ledgerAnswered();
    expect(disclosure()).toBeNull();
    expect(mockOnboarded).toHaveBeenCalledTimes(2);
  });

  it('stops listening once unmounted', async () => {
    const view = await render(<AnalyticsClaimPrompt />);
    await view.unmount();
    expect(mockLedgerListeners).toHaveLength(0);
  });

  // GOO-1102: a grant of an earlier analytics text no longer opens the gate, so it is asked again.
  describe('after a new analytics text', () => {
    it('asks for the new text, and Allow records it without marking a claim ask', async () => {
      await render(<AnalyticsClaimPrompt />);
      mockRegrantFor.mockResolvedValue(UID);
      await ledgerAnswered();
      await waitFor(() => expect(disclosure()).toBeTruthy());
      await fireEvent.press(screen.getByRole('button', { name: 'Allow' }));
      await waitFor(() => expect(disclosure()).toBeNull());
      expect(mockGrant).toHaveBeenCalledWith(UID, 'app_settings');
      expect(mockMark).not.toHaveBeenCalled();
    });

    it('Not now revokes the earlier grant, so the ask is settled for the account', async () => {
      await render(<AnalyticsClaimPrompt />);
      mockRegrantFor.mockResolvedValue(UID);
      await ledgerAnswered();
      await waitFor(() => expect(disclosure()).toBeTruthy());
      await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(disclosure()).toBeNull());
      expect(mockRevoke).toHaveBeenCalledWith(UID);
      expect(mockMark).not.toHaveBeenCalled();
    });

    it('asks the claim question first when both are due', async () => {
      mockAskFor.mockResolvedValue(UID);
      mockRegrantFor.mockResolvedValue(UID);
      await render(<AnalyticsClaimPrompt />);
      await waitFor(() => expect(disclosure()).toBeTruthy());
      await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(mockMark).toHaveBeenCalledWith(UID));
      expect(mockRegrantFor).not.toHaveBeenCalled();
    });
  });
});
