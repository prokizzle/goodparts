import React from 'react';
import { Alert, Linking, Text, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import Purchases from 'react-native-purchases';
import { ReactNativeLegal } from 'react-native-legal';
import SettingsTab from '../../../../app/(tabs)/settings';
import { useJournalStore } from '../../../store/journalStore';
import {
  AccountDeleteBlockedError,
  AuthCancelledError,
  deleteAccount,
  getAccount,
  signOut,
} from '../../../services/accountAuth';
import type { Account } from '../../../services/accountAuth';
import { partialDeletionMessage } from '../deleteAccountCopy';

const mockPush = jest.fn();
let mockIsPro = false;

type FocusEffect = () => void | (() => void);
type FocusEntry = { effect: FocusEffect; cleanup: void | (() => void) };
// Every mounted focus effect, so a test can blur and refocus the screen the way react-navigation
// does: blur runs each effect's cleanup, focus runs the effect again, unmount cleans up whatever
// is still focused.
const mockFocusEntries = new Set<FocusEntry>();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (effect: FocusEffect) =>
      useEffect(() => {
        const entry: FocusEntry = { effect, cleanup: effect() };
        mockFocusEntries.add(entry);
        return () => {
          mockFocusEntries.delete(entry);
          entry.cleanup?.();
        };
      }, [effect]),
  };
});
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('react-native-legal', () => ({ ReactNativeLegal: { launchLicenseListScreen: jest.fn() } }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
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
const mockRestorePurchases = jest.fn();
const mockTrackRestored = jest.fn();
jest.mock('../../../services/funnelMetrics', () => ({
  trackPurchaseRestored: (id: string | null) => mockTrackRestored(id),
}));
jest.mock('../../../revenuecat/provider', () => ({
  useRevenueCat: () => ({
    isPro: mockIsPro,
    customerInfo: null,
    restorePurchases: mockRestorePurchases,
    refreshCustomerInfo: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../../../revenuecat/config', () => ({ ENTITLEMENT_ID: 'pro' }));
// The Android wording, whatever platform the test runs on: the Play fallback is the
// only store URL the screen opens.
jest.mock('../../../revenuecat/storeCopy', () => ({
  manageSubscriptionFallback: () => ({
    title: 'Unavailable',
    message: 'Manage your subscription from Google Play.',
    url: 'https://play.google.com/store/account/subscriptions',
  }),
}));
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
  accountDeleteBlockedReason: jest.fn().mockReturnValue(null),
  SIGNED_OUT: { signedIn: false },
  AuthCancelledError: class AuthCancelledError extends Error {},
  AccountDeleteBlockedError: class AccountDeleteBlockedError extends Error {},
}));
// The real copy, with partialDeletionMessage spied on: the seam test below asks what the screen
// passes it, which the alert text cannot show while the provider sentence is unapproved.
jest.mock('../deleteAccountCopy', () => {
  const actual = jest.requireActual('../deleteAccountCopy');
  return { ...actual, partialDeletionMessage: jest.fn(actual.partialDeletionMessage) };
});
jest.mock('../../../supabase/config', () => ({}));
jest.mock('../../../services/transcription/registry', () => ({ cloudTranscriptionEnabled: () => false }));
jest.mock('../../../services/transcriptionPreference', () => ({ cachedTranscriptionPreference: () => ({ choice: null }) }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));

const HELP_URL = 'https://feelingmindful.com/support';
const PLAY_SUBSCRIPTIONS_URL = 'https://play.google.com/store/account/subscriptions';

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };
const mockOpenBrowser = WebBrowser.openBrowserAsync as jest.Mock;
const reset = jest.fn();
const initialize = jest.fn().mockResolvedValue(undefined);

let openURLSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockIsPro = false;
  const state = { entries: [{ id: 'e1' }, { id: 'e2' }], parts: [{ id: 'p1' }], uid: 'u1' };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = jest.fn(() => ({ reset, initialize }));
  (getAccount as jest.Mock).mockResolvedValue({ signedIn: true, name: 'Nick', provider: 'apple' });
  (signOut as jest.Mock).mockResolvedValue({ signedIn: false });
  mockOpenBrowser.mockResolvedValue({ type: 'cancel' });
  openURLSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

afterEach(() => {
  openURLSpy.mockRestore();
});

function alertButtons(spy: jest.SpyInstance, call = 0): AlertButton[] {
  return spy.mock.calls[call][2] as AlertButton[];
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

// The screen stays mounted while it is out of focus: another tab, or a settings sub-screen
// pushed above it.
async function blurScreen() {
  await act(async () => {
    for (const entry of mockFocusEntries) {
      entry.cleanup?.();
      entry.cleanup = undefined;
    }
  });
}

async function focusScreen() {
  await act(async () => {
    for (const entry of mockFocusEntries) entry.cleanup = entry.effect();
  });
}

describe('SettingsTab', () => {
  it('opens the offline native license list from Settings', async () => {
    await render(<SettingsTab />);
    await fireEvent.press(screen.getByText('Open-source licenses'));
    expect(ReactNativeLegal.launchLicenseListScreen).toHaveBeenCalledWith('Open-source licenses');
  });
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

  it('opens the support centre in the in-app browser, not an email address, from Contact support', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));

    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledWith(HELP_URL));
    expect(openURLSpy).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it('opens Help & guides in the in-app browser', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Help & guides'));

    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledWith(HELP_URL));
    expect(openURLSpy).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it('falls back to the system browser when the in-app browser cannot open support', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockOpenBrowser.mockRejectedValue(new Error('No matching browser activity found'));
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));

    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(HELP_URL));
    expect(alert).not.toHaveBeenCalled();
  });

  it('gives the support URL when neither browser can open Contact support', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockOpenBrowser.mockRejectedValue(new Error('unavailable'));
    openURLSpy.mockRejectedValue(new Error('no browser'));
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Couldn’t open support',
        'Visit https://feelingmindful.com/support in your browser to contact support.',
      ),
    );
  });

  it('gives the help URL when neither browser can open it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockOpenBrowser.mockRejectedValue(new Error('unavailable'));
    openURLSpy.mockRejectedValue(new Error('no browser'));
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Help & guides'));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith('Couldn’t open help', 'Visit https://feelingmindful.com/support in your browser.'),
    );
  });

  // The first tap's system fallback settles only after a later tap has started, whose in-app
  // browser on iOS stays pending until dismissed. Any later link tap on the screen supersedes it.
  it.each([
    ['Contact support', 'still open', () => new Promise<never>(() => {})],
    ['Help & guides', 'already closed', () => Promise.resolve({ type: 'cancel' })],
  ])(
    'does not alert for a support failure that lands after a later tap on %s whose browser is %s',
    async (secondRow, _state, secondBrowser) => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const firstSystem = deferred<void>();
      mockOpenBrowser.mockRejectedValueOnce(new Error('unavailable')).mockImplementationOnce(secondBrowser);
      openURLSpy.mockReturnValueOnce(firstSystem.promise);
      await render(<SettingsTab />);

      await fireEvent.press(screen.getByText('Contact support'));
      await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(HELP_URL));
      await fireEvent.press(screen.getByText(secondRow));
      await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledTimes(2));

      await act(async () => {
        firstSystem.reject(new Error('no browser'));
        await flushAsync();
      });

      expect(alert).not.toHaveBeenCalled();
    },
  );

  // Leaving Settings cancels its link taps: a failure that settles afterwards has no screen to
  // report to, so it must not raise an Alert over whatever the user went to next.
  it('does not alert for a support failure that lands after the screen unmounts', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const system = deferred<void>();
    mockOpenBrowser.mockRejectedValueOnce(new Error('unavailable'));
    openURLSpy.mockReturnValueOnce(system.promise);
    const { unmount } = await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));
    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(HELP_URL));
    await unmount();

    await act(async () => {
      system.reject(new Error('no browser'));
      await flushAsync();
    });

    expect(alert).not.toHaveBeenCalled();
  });

  // Losing focus does not unmount Settings: the tab navigator keeps inactive tabs mounted and
  // the settings sub-screens push above it. A failure that settles afterwards would alert over
  // whatever the user went to next.
  it('does not alert for a support failure that lands after Settings loses focus', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const system = deferred<void>();
    mockOpenBrowser.mockRejectedValueOnce(new Error('unavailable'));
    openURLSpy.mockReturnValueOnce(system.promise);
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('Contact support'));
    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(HELP_URL));
    await blurScreen();

    await act(async () => {
      system.reject(new Error('no browser'));
      await flushAsync();
    });

    expect(alert).not.toHaveBeenCalled();
  });

  it('still alerts for a support failure from a tap made after Settings regains focus', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockOpenBrowser.mockRejectedValue(new Error('unavailable'));
    openURLSpy.mockRejectedValue(new Error('no browser'));
    await render(<SettingsTab />);
    await blurScreen();
    await focusScreen();

    await fireEvent.press(screen.getByText('Contact support'));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Couldn’t open support',
        'Visit https://feelingmindful.com/support in your browser to contact support.',
      ),
    );
  });

  // A store URL, not a web page: Linking lets Google Play's app claim it, where an
  // in-app browser would show Play's website instead.
  it('sends the Google Play subscriptions fallback through Linking, not the in-app browser', async () => {
    mockIsPro = true;
    (Purchases.showManageSubscriptions as jest.Mock).mockRejectedValue(new Error('no sheet'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('GoodParts Pro'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Unavailable', expect.any(String), expect.any(Array)));
    const openPlay = alertButtons(alert).find((button) => button.text === 'Open Google Play');
    openPlay?.onPress?.();

    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(PLAY_SUBSCRIPTIONS_URL));
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  it('gives the Google Play URL when the subscriptions fallback cannot open it', async () => {
    mockIsPro = true;
    (Purchases.showManageSubscriptions as jest.Mock).mockRejectedValue(new Error('no sheet'));
    openURLSpy.mockRejectedValue(new Error('no handler'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsTab />);

    await fireEvent.press(screen.getByText('GoodParts Pro'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Unavailable', expect.any(String), expect.any(Array)));
    const openPlay = alertButtons(alert).find((button) => button.text === 'Open Google Play');
    openPlay?.onPress?.();

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        'Couldn’t open Google Play',
        `Open ${PLAY_SUBSCRIPTIONS_URL} in your browser.`,
      ),
    );
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  it('runs one restore and counts one purchase_restored for a double tap (GOO-776)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    try {
      let finish: (info: unknown) => void = () => {};
      mockRestorePurchases.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      await render(<SettingsTab />);
      await act(async () => {
        fireEvent.press(screen.getByText('Restore purchases'));
        fireEvent.press(screen.getByText('Restore purchases'));
      });
      await act(async () => {
        finish({ entitlements: { active: { pro: { productIdentifier: 'com.feelingmindful.goodparts.monthly' } } } });
      });

      expect(mockRestorePurchases).toHaveBeenCalledTimes(1);
      expect(mockTrackRestored).toHaveBeenCalledTimes(1);
    } finally {
      alert.mockRestore();
    }
  });

  it('reports a Play restore by subscription and base plan, as the paywall does (goodparts-9yw)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    try {
      await render(<SettingsTab />);
      mockRestorePurchases.mockResolvedValueOnce({
        entitlements: { active: { pro: { productIdentifier: 'goodparts_pro', productPlanIdentifier: 'annual' } } },
      });
      await fireEvent.press(screen.getByText('Restore purchases'));
      await waitFor(() => expect(alert).toHaveBeenCalledWith('Restore complete', expect.any(String)));
      expect(mockTrackRestored.mock.calls).toEqual([['goodparts_pro:annual']]);
    } finally {
      alert.mockRestore();
    }
  });

  it('counts purchase_restored only when the restore brings the entitlement back (GOO-776)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    try {
      await render(<SettingsTab />);
      mockRestorePurchases.mockResolvedValueOnce({ entitlements: { active: {} } });
      await fireEvent.press(screen.getByText('Restore purchases'));
      await waitFor(() => expect(alert).toHaveBeenCalledWith('No purchases found', expect.any(String)));
      expect(mockTrackRestored).not.toHaveBeenCalled();

      mockRestorePurchases.mockResolvedValueOnce({
        entitlements: { active: { pro: { productIdentifier: 'com.feelingmindful.goodparts.monthly' } } },
      });
      await fireEvent.press(screen.getByText('Restore purchases'));
      await waitFor(() => expect(alert).toHaveBeenCalledWith('Restore complete', expect.any(String)));
      expect(mockTrackRestored.mock.calls).toEqual([['com.feelingmindful.goodparts.monthly']]);

      mockRestorePurchases.mockRejectedValueOnce(new Error('offline'));
      await fireEvent.press(screen.getByText('Restore purchases'));
      await waitFor(() => expect(alert).toHaveBeenCalledWith('Restore failed', expect.any(String)));
      expect(mockTrackRestored).toHaveBeenCalledTimes(1);
    } finally {
      alert.mockRestore();
    }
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

it('opens the microphone setting and explains a failed hand-off', async () => {
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<SettingsTab />);
  await fireEvent.press(screen.getByText('Microphone'));
  expect(openSettings).toHaveBeenCalledTimes(1);
  openSettings.mockRejectedValueOnce(new Error('unavailable'));
  await fireEvent.press(screen.getByText('Microphone'));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Couldn’t open Settings', expect.stringContaining('microphone')));
  openSettings.mockRestore();
  alert.mockRestore();
});

it('explains anonymous recovery limits even when the journal has a backend uid', async () => {
  (getAccount as jest.Mock).mockResolvedValue({ signedIn: false, name: null, provider: null });
  await render(<SettingsTab />);
  expect(screen.getByText(/not linked to a sign-in/)).toBeTruthy();
  expect(screen.getByText(/keep access if you lose this session/)).toBeTruthy();
});

it('says nothing about recovery while a refocus re-reads the account under the same uid', async () => {
  // linkIdentity upgrades an anonymous user IN PLACE and keeps the uid, so the refocus after
  // that sign-in renders the stale signed-out account against an unchanged uid. Nothing in the
  // identity marks it stale — only clearing the marker per focus does (GOO-544).
  (getAccount as jest.Mock).mockResolvedValue({ signedIn: false, name: null, provider: null });
  await render(<SettingsTab />);
  await waitFor(() => expect(screen.getByText(/not linked to a sign-in/)).toBeTruthy());

  const pending = deferred<Account>();
  (getAccount as jest.Mock).mockReturnValue(pending.promise);
  await blurScreen();
  await focusScreen();
  expect(screen.queryByText(/not linked to a sign-in/)).toBeNull();

  await act(async () => {
    pending.resolve({ signedIn: true, name: 'Nick', provider: 'apple' });
  });
  expect(screen.queryByText(/not linked to a sign-in/)).toBeNull();
});

it('leaves both account rows inert until the account read answers (GOO-525)', async () => {
  // The placeholder account is SIGNED_OUT. Before this, a signed-in user could open the
  // "you are not signed in" delete dialog, or be offered "Sign in", during the first fetch.
  const pending = deferred<Account>();
  (getAccount as jest.Mock).mockReturnValue(pending.promise);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<SettingsTab />);

  expect(screen.queryByText('Sign in')).toBeNull();
  await fireEvent.press(screen.getByText('Account'));
  await fireEvent.press(screen.getByText('Delete My Account and Data'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(alert).not.toHaveBeenCalled();

  await act(async () => {
    pending.resolve({ signedIn: true, name: 'Nick', provider: 'apple' });
  });
  expect(screen.getByText('Sign out')).toBeTruthy();
  alert.mockRestore();
});

it('deletes only the account the user confirmed against, uid included', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  (getAccount as jest.Mock).mockResolvedValue({ signedIn: true, name: 'Nick', provider: 'apple', uid: 'u-confirmed' });
  (deleteAccount as jest.Mock).mockResolvedValue({
    account: { signedIn: false },
    audio: { kind: 'confirmed' },
    outstandingArtifacts: 0,
    residueKnown: true,
  });
  await render(<SettingsTab />);
  await waitFor(() => expect(screen.getByText('Sign out')).toBeTruthy());

  await fireEvent.press(screen.getByText('Delete My Account and Data'));
  const [, confirm] = alertButtons(alert);
  confirm.onPress?.();

  // The whole account the dialog was opened for, uid included, not just its signed-in state.
  await waitFor(() =>
    expect(deleteAccount).toHaveBeenCalledWith({ signedIn: true, name: 'Nick', provider: 'apple', uid: 'u-confirmed' }),
  );
  alert.mockRestore();
});

describe('the partial-deletion alert (GOO-1046)', () => {
  // A purge that could not confirm itself, so the partial alert shows.
  async function deleteWithPartialOutcome(
    alert: jest.SpyInstance,
    facts: { providerCopiesUnconfirmed: boolean; residueKnown: boolean },
  ) {
    (deleteAccount as jest.Mock).mockResolvedValue({
      account: { signedIn: false },
      audio: { kind: 'confirmed' },
      outstandingArtifacts: facts.residueKnown ? 2 : 0,
      ...facts,
    });
    await render(<SettingsTab />);
    await waitFor(() => expect(screen.getByText('Sign out')).toBeTruthy());
    await fireEvent.press(screen.getByText('Delete My Account and Data'));
    const [, confirm] = alertButtons(alert);
    await act(async () => {
      confirm.onPress?.();
    });
    await waitFor(() => expect(partialDeletionMessage).toHaveBeenCalled());
  }

  // #986 review: residueKnown too, so an uncounted residue drops the "recorded" sentence.
  it.each([
    { providerCopiesUnconfirmed: true, residueKnown: true },
    { providerCopiesUnconfirmed: false, residueKnown: true },
    { providerCopiesUnconfirmed: false, residueKnown: false },
  ])('passes the deletion’s facts (%o) into the message', async (facts) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await deleteWithPartialOutcome(alert, facts);

    expect(partialDeletionMessage).toHaveBeenCalledTimes(1);
    expect(partialDeletionMessage).toHaveBeenCalledWith(
      expect.objectContaining({ partialTitle: 'Account deleted' }),
      expect.objectContaining(facts),
    );
    // And the alert shows what it returned.
    const shown = (partialDeletionMessage as jest.Mock).mock.results[0]?.value;
    expect(alert).toHaveBeenCalledWith('Account deleted', shown);
    if (!facts.residueKnown) expect(shown).not.toMatch(/We’ve recorded them/);
    alert.mockRestore();
  });
});

it('does not offer sign-in when the identity could not be verified (GOO-525)', async () => {
  // Signing in again from a session that is really linked fails, and then shows the
  // anonymous-data warning over copy that is false for it (defect 24).
  (getAccount as jest.Mock).mockResolvedValue({ signedIn: false, name: null, provider: null, identityUnknown: true });
  await render(<SettingsTab />);
  await waitFor(() => expect(screen.getByText('Check sign-in')).toBeTruthy());

  expect(screen.queryByText('Sign in')).toBeNull();
  await fireEvent.press(screen.getByText('Check sign-in'));
  expect(mockPush).not.toHaveBeenCalled();
});

describe('deleting an account with Sign in with Apple (GOO-837)', () => {
  const appleAccount: Account = { signedIn: true, name: 'Sam', provider: 'apple', uid: 'u-apple', appleLinked: true };

  async function confirmDelete(alert: jest.SpyInstance): Promise<void> {
    await render(<SettingsTab />);
    await waitFor(() => expect(screen.getByText('Sign out')).toBeTruthy());
    await fireEvent.press(screen.getByText('Delete My Account and Data'));
    const [, confirm] = alertButtons(alert);
    await act(async () => {
      confirm.onPress?.();
    });
  }

  it('warns an iPhone Apple account that Apple will ask to confirm', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (getAccount as jest.Mock).mockResolvedValue(appleAccount);
    await render(<SettingsTab />);
    await waitFor(() => expect(screen.getByText('Sign out')).toBeTruthy());
    await fireEvent.press(screen.getByText('Delete My Account and Data'));
    expect(alert.mock.calls[0][1]).toMatch(/Apple then asks you to confirm with your Apple ID/);
    alert.mockRestore();
  });

  it('does not mention Apple for an account without it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (getAccount as jest.Mock).mockResolvedValue({ signedIn: true, name: 'Sam', provider: 'google', uid: 'u-g' });
    await render(<SettingsTab />);
    await waitFor(() => expect(screen.getByText('Sign out')).toBeTruthy());
    await fireEvent.press(screen.getByText('Delete My Account and Data'));
    expect(alert.mock.calls[0][1]).not.toMatch(/Apple ID/);
    alert.mockRestore();
  });

  it('treats a cancelled Apple sheet as backing out: no failure copy, nothing reset', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (getAccount as jest.Mock).mockResolvedValue(appleAccount);
    (deleteAccount as jest.Mock).mockRejectedValue(new AuthCancelledError());
    await confirmDelete(alert);
    await waitFor(() => expect(deleteAccount).toHaveBeenCalled());
    // Only the confirmation dialog itself was shown.
    expect(alert).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
    expect(screen.getByText('Sign out')).toBeTruthy();
    alert.mockRestore();
  });

  it('shows the blocked reason when Apple could not disconnect the sign-in', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (getAccount as jest.Mock).mockResolvedValue(appleAccount);
    (deleteAccount as jest.Mock).mockRejectedValue(new AccountDeleteBlockedError('Synthetic blocked reason.'));
    await confirmDelete(alert);
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Cannot delete yet', 'Synthetic blocked reason.'));
    expect(reset).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});
