import React from 'react';
import { Alert, Linking, Text, type AlertButton } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import SettingsTab from '../../../../app/(tabs)/settings';
import { useJournalStore } from '../../../store/journalStore';
import { getAccount, signOut } from '../../../services/accountAuth';

const mockPush = jest.fn();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-constants', () => ({ expoConfig: { version: '9.9.9' } }));
jest.mock('react-native-purchases', () => ({ showManageSubscriptions: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    accent: '#c4956a', accentText: '#7a5534', background: '#f4f1ec', surfaceCard: '#fff', hairline: '#eee',
    primary: '#3f5038', textOnPrimary: '#fff', textPrimary: '#222', textSecondary: '#555', textMuted: '#888',
    error: '#b00', errorText: '#900',
  };
  return { useTheme: () => ({ colors, scheme: 'light', type: makeTypography(colors) }) };
});
jest.mock('../SettingsRow', () => {
  const { Text: RNText } = jest.requireActual('react-native');
  return {
    SettingsRow: ({ title, onPress }: { title: string; onPress?: () => void }) => (
      <RNText onPress={onPress}>{title}</RNText>
    ),
  };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../PaywallView', () => ({ PaywallView: () => null }));
jest.mock('../../../revenuecat/provider', () => ({
  useRevenueCat: () => ({
    isPro: false,
    customerInfo: null,
    restorePurchases: jest.fn(),
    refreshCustomerInfo: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../../../revenuecat/config', () => ({ ENTITLEMENT_ID: 'pro' }));
jest.mock('../../../services/reminderPreferences', () => ({
  getReminders: jest.fn().mockResolvedValue({}),
  formatReminderSummary: () => 'Off',
  DEFAULT_REMINDERS: {},
}));
jest.mock('../../../services/appLockPreferences', () => ({
  getAppLock: jest.fn().mockResolvedValue({ enabled: false }),
  DEFAULT_APP_LOCK: { enabled: false },
}));
jest.mock('../../../services/appearancePreferences', () => ({
  getAppearance: jest.fn().mockResolvedValue({ textSize: 'medium' }),
  DEFAULT_APPEARANCE: { textSize: 'medium' },
}));
jest.mock('../../../services/accountAuth', () => ({
  getAccount: jest.fn(),
  signOut: jest.fn(),
  deleteAccount: jest.fn(),
  SIGNED_OUT: { signedIn: false },
}));
jest.mock('../../../supabase/config', () => ({ USE_SUPABASE: true }));
jest.mock('../../../services/transcription/registry', () => ({ cloudTranscriptionEnabled: () => false }));
jest.mock('../../../services/transcriptionPreference', () => ({ cachedTranscriptionPreference: () => ({ choice: null }) }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };
const reset = jest.fn();
const initialize = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  jest.clearAllMocks();
  const state = { entries: [{ id: 'e1' }, { id: 'e2' }], parts: [{ id: 'p1' }], uid: 'u1' };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = jest.fn(() => ({ reset, initialize }));
  (getAccount as jest.Mock).mockResolvedValue({ signedIn: true, name: 'Nick', provider: 'apple' });
  (signOut as jest.Mock).mockResolvedValue({ signedIn: false });
});

function alertButtons(spy: jest.SpyInstance, call = 0): AlertButton[] {
  return spy.mock.calls[call][2] as AlertButton[];
}

describe('SettingsTab', () => {
  it('confirms before signing out, and signs out only on the destructive choice', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsTab />);
    await waitFor(() => expect(screen.getByText('Sign out')).toBeTruthy());

    await fireEvent.press(screen.getByText('Sign out'));

    expect(signOut).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Sign out?', expect.any(String), expect.any(Array), { cancelable: true });
    const [cancel, confirm] = alertButtons(alert);
    expect(cancel.style).toBe('cancel');
    expect(confirm.style).toBe('destructive');

    confirm.onPress?.();
    await waitFor(() => expect(initialize).toHaveBeenCalled());
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalled();
  });

  it('opens sign-in without a confirmation when signed out', async () => {
    (getAccount as jest.Mock).mockResolvedValue({ signedIn: false });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsTab />);
    await waitFor(() => expect(getAccount).toHaveBeenCalled());

    await fireEvent.press(screen.getByText('Sign in'));

    expect(mockPush).toHaveBeenCalledWith('/settings/sign-in');
    expect(alert).not.toHaveBeenCalled();
  });

  it('opens the support centre, not an email address, from Contact support', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));

    await waitFor(() => expect(openURL).toHaveBeenCalledWith('https://support.feelingmindful.com'));
    expect(openURL).not.toHaveBeenCalledWith(expect.stringMatching(/^mailto:/));
  });

  it('gives the support URL when Contact support cannot open it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no browser'));
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Couldn’t open support',
        'Visit https://support.feelingmindful.com in your browser to contact support.',
      ),
    );
  });

  it('gives the help URL when it cannot be opened', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no browser'));
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Help & guides'));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith('Couldn’t open help', 'Visit https://support.feelingmindful.com in your browser.'),
    );
  });

  it('renders the entry and part counts in tabular figures', async () => {
    await render(<SettingsTab />);
    const counts = screen.getByText(/2 entries/);
    expect(counts.props.numberOfLines).toBe(1);
    const flat = Object.assign({}, ...[counts.props.style].flat(Infinity).filter(Boolean));
    expect(flat.fontVariant).toEqual(['tabular-nums']);
    expect(Text).toBeDefined();
  });
});
