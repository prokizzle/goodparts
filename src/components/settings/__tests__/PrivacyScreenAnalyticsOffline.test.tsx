/**
 * GOO-969: Privacy & data with the real analytics row, offline. The withdrawals cannot be read,
 * and analytics can still be turned off, because a revoke stops capture on the device first.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import PrivacyScreen from '../../../../app/settings/privacy';
import { getAccount, type Account } from '../../../services/accountAuth';
import { revokeAnalyticsConsent } from '../../../services/analyticsConsentActions';
import { activeProcessingWithdrawals } from '../../../supabase/journal';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: () => () => {} }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../services/accountAuth', () => ({ getAccount: jest.fn() }));
jest.mock('../../../services/transcriptionPreference', () => ({ forgetCloudConsent: jest.fn() }));
// The collection toggle reads the device grant; this file is about the analytics row (GOO-918).
jest.mock('../CollectionConsentRow', () => ({ CollectionConsentRow: () => null }));
jest.mock('../../../services/consentLedger', () => ({ syncConsentLedger: jest.fn(async () => {}) }));
jest.mock('../../../services/chatgptConnection', () => ({
  loadChatGptGrants: jest.fn(async () => []),
  disconnectChatGpt: jest.fn(),
}));
jest.mock('../../../services/analyticsConsent', () => ({
  analyticsConsentState: () => 'granted',
  onAnalyticsConsentChange: () => () => {},
  noteAnalyticsProcessingWithdrawn: jest.fn(),
}));
jest.mock('../../../services/analyticsConsentActions', () => ({
  grantAnalyticsConsent: jest.fn(),
  pendingAnalyticsIntent: jest.fn(async () => null),
  revokeAnalyticsConsent: jest.fn(async () => true),
}));
const mockLegalNoticesRow = jest.fn((_props: { uid: string }) => null);
jest.mock('../LegalNoticesRow', () => ({
  LegalNoticesRow: (props: { uid: string }) => mockLegalNoticesRow(props),
}));
jest.mock('../../../supabase/journal', () => ({
  activeProcessingWithdrawals: jest.fn(),
  withdrawAccountProcessing: jest.fn(),
  reinstateAccountProcessing: jest.fn(),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = '44444444-4444-4444-8444-444444444444';
const SIGNED_IN: Account = { signedIn: true, provider: 'apple', name: 'Sam', uid: UID };

it('keeps the analytics toggle when the withdrawals cannot be read, and turning it off revokes', async () => {
  (getAccount as jest.Mock).mockResolvedValue(SIGNED_IN);
  (activeProcessingWithdrawals as jest.Mock).mockRejectedValue(new Error('offline'));
  await render(<PrivacyScreen />);
  await waitFor(() => expect(screen.getByText(/couldn’t load your account controls/)).toBeTruthy());

  const toggle = screen.getByLabelText('Usage analytics');
  expect(toggle.props.value).toBe(true);
  expect(toggle.props.disabled).toBe(false);
  await fireEvent(toggle, 'valueChange', false);
  expect(revokeAnalyticsConsent).toHaveBeenCalledWith(UID);
});
