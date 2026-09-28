import React from 'react';
import { Alert, Platform } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import SignInScreen from '../../../../app/settings/sign-in';

let mockTheme: { scheme: 'light' | 'dark' | 'system'; resolved: 'light' | 'dark' } = {
  scheme: 'system',
  resolved: 'light',
};
const mockBack = jest.fn();
const mockSignIn = jest.fn();
const mockInitialize = jest.fn();
const mockHasPendingMergeClaim = jest.fn();
const mockSyncPurchases = jest.fn();

jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('expo-apple-authentication', () => {
  const { View } = jest.requireActual('react-native');
  return {
    AppleAuthenticationButton: (props: object) => <View testID="apple-button" {...props} />,
    AppleAuthenticationButtonType: { SIGN_IN: 0 },
    AppleAuthenticationButtonStyle: { WHITE: 'white', BLACK: 'black' },
  };
});
jest.mock('@react-native-google-signin/google-signin', () => {
  const { View } = jest.requireActual('react-native');
  const GoogleSigninButton = (props: object) => <View testID="google-button" {...props} />;
  GoogleSigninButton.Size = { Wide: 'wide' };
  GoogleSigninButton.Color = { Dark: 'dark', Light: 'light' };
  return { GoogleSigninButton };
});
jest.mock('../../../services/accountAuth', () => {
  class AuthCancelledError extends Error {}
  return { signIn: (...args: unknown[]) => mockSignIn(...args), AuthCancelledError };
});
jest.mock('../../../services/googleSignInErrors', () => {
  class GoogleSignInError extends Error {}
  return {
    GoogleSignInError,
    googleSignInFailureCopy: () => ({ title: 'Google title', message: 'Google message' }),
  };
});
jest.mock('../../../services/anonymousDataGuard', () => {
  class AnonymousDataMergeDeferredError extends Error {}
  class AnonymousDataWouldBeLostError extends Error {
    entryCount = 2;
    pendingTakeCount = 1;
  }
  class SignInBusyError extends Error {
    reason = 'held';
  }
  class SignInSupersededError extends Error {}
  return {
    AnonymousDataMergeDeferredError,
    AnonymousDataWouldBeLostError,
    SignInBusyError,
    SignInSupersededError,
    anonymousDataWarning: () => ({ title: 'Lost title', message: 'Lost message' }),
    mergeDeferredWarning: () => ({ title: 'Deferred title', message: 'Deferred message' }),
    signInBusyWarning: (reason: string) => ({ title: 'Busy title', message: reason }),
  };
});
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ initialize: (callbacks: unknown) => mockInitialize(callbacks) }) },
}));
jest.mock('../../../revenuecat/provider', () => ({
  useRevenueCat: () => ({ syncPurchases: mockSyncPurchases }),
}));
// The screen asks whether a merge claim is still waiting (GOO-523). The real module pulls in
// secure storage and AsyncStorage, which have no native side under jest.
jest.mock('../../../supabase/auth', () => ({ hasPendingMergeClaim: () => mockHasPendingMergeClaim() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette), ...mockTheme }) };
});

const guard = jest.requireMock('../../../services/anonymousDataGuard');
const accountAuth = jest.requireMock('../../../services/accountAuth');
const googleErrors = jest.requireMock('../../../services/googleSignInErrors');

const SIGN_IN_FAILED = 'We couldn’t sign you in. Please try again.';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets a flow that outlived its screen run to the end; no act, as nothing is mounted. */
async function settle() {
  for (let i = 0; i < 4; i += 1) await new Promise((r) => setTimeout(r, 0));
}

async function pressGoogle() {
  const { onPress } = screen.getByTestId('google-button').props;
  await act(async () => {
    onPress();
  });
}

async function tapGoogle() {
  await pressGoogle();
  await act(async () => {
    await settle();
  });
}

/** Starts a sign-in that waits on `pending`, then closes the screen before it settles. */
async function startThenClose(pending: Promise<unknown>) {
  mockSignIn.mockReturnValue(pending);
  await render(<SignInScreen />);
  await pressGoogle();
  await screen.unmount();
}

let alertSpy: jest.SpyInstance;
let order: string[];

beforeEach(() => {
  order = [];
  for (const mock of [mockBack, mockSignIn, mockInitialize, mockHasPendingMergeClaim, mockSyncPurchases]) mock.mockReset();
  mockSyncPurchases.mockResolvedValue({});
  mockInitialize.mockImplementation(async () => {
    order.push('initialize');
  });
  mockHasPendingMergeClaim.mockImplementation(async () => {
    order.push('hasPendingMergeClaim');
    return false;
  });
  mockBack.mockImplementation(() => {
    order.push('back');
  });
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {
    order.push('alert');
  });
});

afterEach(() => alertSpy.mockRestore());

describe('SignInScreen brand buttons', () => {
  const originalOS = Platform.OS;
  beforeAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'ios' });
  });
  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => originalOS });
  });

  it('follows the resolved palette when the preference is System on a dark device', async () => {
    mockTheme = { scheme: 'system', resolved: 'dark' };
    await render(<SignInScreen />);
    expect(screen.getByTestId('apple-button').props.buttonStyle).toBe('white');
    expect(screen.getByTestId('google-button').props.color).toBe('dark');
  });

  it('uses the light variants when the resolved palette is light', async () => {
    mockTheme = { scheme: 'system', resolved: 'light' };
    await render(<SignInScreen />);
    expect(screen.getByTestId('apple-button').props.buttonStyle).toBe('black');
    expect(screen.getByTestId('google-button').props.color).toBe('light');
  });
});

describe('SignInScreen sign-in flow', () => {
  it('starts one native flow for two taps in the same render', async () => {
    const pending = deferred<{ signedIn: boolean }>();
    mockSignIn.mockReturnValue(pending.promise);
    await render(<SignInScreen />);
    const { onPress } = screen.getByTestId('google-button').props;

    await act(async () => {
      onPress();
      onPress();
    });
    expect(mockSignIn).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ signedIn: true });
      await settle();
    });
  });

  it('lets a later tap start a new flow once the first has settled', async () => {
    mockSignIn.mockResolvedValue({ signedIn: false });
    await render(<SignInScreen />);
    await tapGoogle();
    await tapGoogle();
    expect(mockSignIn).toHaveBeenCalledTimes(2);
  });

  it('re-bootstraps once and leaves after a successful sign-in', async () => {
    mockSignIn.mockResolvedValue({ signedIn: true });
    await render(<SignInScreen />);
    await tapGoogle();
    expect(order).toEqual(['initialize', 'back']);
  });

  it('syncs purchases once after an anonymous claim even when re-bootstrap reports it again', async () => {
    mockSignIn.mockImplementation(async (_provider, callbacks) => {
      await callbacks.onAnonymousClaimed('permanent-user');
      return { signedIn: true, uid: 'permanent-user', anonymousDataClaimed: true };
    });
    mockInitialize.mockImplementationOnce(async (callbacks) => {
      order.push('initialize');
      await callbacks.onAnonymousClaimed('permanent-user');
    });
    await render(<SignInScreen />);
    await tapGoogle();
    expect(mockSyncPurchases).toHaveBeenCalledWith('permanent-user');
    expect(mockSyncPurchases).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['initialize', 'back']);
  });

  it('does not show sign-in failure when post-claim purchase sync fails', async () => {
    mockSignIn.mockImplementation(async (_provider, callbacks) => {
      await callbacks.onAnonymousClaimed('permanent-user');
      return { signedIn: true, uid: 'permanent-user', anonymousDataClaimed: true };
    });
    mockSyncPurchases.mockRejectedValue(new Error('RevenueCat sync unavailable'));
    await render(<SignInScreen />);
    await tapGoogle();
    expect(mockInitialize).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(SIGN_IN_FAILED)).toBeNull();
    expect(screen.queryByText(/Google title/)).toBeNull();
  });

  it('still re-bootstraps, but does not navigate, when the sign-in succeeds after Close', async () => {
    const pending = deferred<{ signedIn: boolean }>();
    await startThenClose(pending.promise);
    pending.resolve({ signedIn: true });
    await settle();
    expect(order).toEqual(['initialize']);
  });

  it('says nothing when a newer sign-in superseded this one, and still re-bootstraps', async () => {
    mockSignIn.mockRejectedValue(new guard.SignInSupersededError());
    await render(<SignInScreen />);
    await tapGoogle();
    expect(order).toEqual(['initialize']);
    expect(screen.queryByText(SIGN_IN_FAILED)).toBeNull();
    expect(screen.queryByText(/Google title/)).toBeNull();
  });

  it('warns about a deferred merge only after re-bootstrapping shows a claim still waiting', async () => {
    mockSignIn.mockRejectedValue(new guard.AnonymousDataMergeDeferredError());
    mockHasPendingMergeClaim.mockImplementation(async () => {
      order.push('hasPendingMergeClaim');
      return true;
    });
    await render(<SignInScreen />);
    await tapGoogle();
    expect(order).toEqual(['initialize', 'hasPendingMergeClaim', 'alert', 'back']);
    expect(alertSpy).toHaveBeenCalledWith('Deferred title', 'Deferred message');
  });

  it('leaves without a warning when the re-bootstrap finished the deferred merge', async () => {
    mockSignIn.mockRejectedValue(new guard.AnonymousDataMergeDeferredError());
    await render(<SignInScreen />);
    await tapGoogle();
    expect(order).toEqual(['initialize', 'hasPendingMergeClaim', 'back']);
  });

  it('warns about a deferred merge that lands after Close, without navigating', async () => {
    const pending = deferred<never>();
    mockHasPendingMergeClaim.mockResolvedValue(true);
    await startThenClose(pending.promise);
    pending.reject(new guard.AnonymousDataMergeDeferredError());
    await settle();
    expect(alertSpy).toHaveBeenCalledWith('Deferred title', 'Deferred message');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('explains a busy refusal in an Alert, not inline, and stays', async () => {
    mockSignIn.mockRejectedValue(new guard.SignInBusyError());
    await render(<SignInScreen />);
    await tapGoogle();
    expect(order).toEqual(['alert', 'initialize']);
    expect(alertSpy).toHaveBeenCalledWith('Busy title', 'held');
    expect(screen.queryByText('held')).toBeNull();
  });

  it('explains a refusal that would strand anonymous data in an Alert, and stays', async () => {
    mockSignIn.mockRejectedValue(new guard.AnonymousDataWouldBeLostError());
    await render(<SignInScreen />);
    await tapGoogle();
    expect(alertSpy).toHaveBeenCalledWith('Lost title', 'Lost message');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('shows nothing when the native sheet was dismissed, and re-bootstraps once', async () => {
    mockSignIn.mockRejectedValue(new accountAuth.AuthCancelledError());
    await render(<SignInScreen />);
    await tapGoogle();
    expect(order).toEqual(['initialize']);
  });

  it('shows a sign-in that did not become permanent inline, and stays', async () => {
    mockSignIn.mockResolvedValue({ signedIn: false });
    await render(<SignInScreen />);
    await tapGoogle();
    expect(screen.getByText(SIGN_IN_FAILED)).toBeTruthy();
    expect(order).toEqual(['initialize']);
  });

  it('shows a Google failure inline, and stays', async () => {
    mockSignIn.mockRejectedValue(new googleErrors.GoogleSignInError());
    await render(<SignInScreen />);
    await tapGoogle();
    expect(screen.getByText('Google title. Google message')).toBeTruthy();
    expect(order).toEqual(['initialize']);
  });

  it('alerts a sign-in that did not become permanent when it lands after Close', async () => {
    const pending = deferred<{ signedIn: boolean }>();
    await startThenClose(pending.promise);
    pending.resolve({ signedIn: false });
    await settle();
    expect(alertSpy).toHaveBeenCalledWith('Sign-in failed', SIGN_IN_FAILED);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('alerts a Google failure that lands after Close', async () => {
    const pending = deferred<never>();
    await startThenClose(pending.promise);
    pending.reject(new googleErrors.GoogleSignInError());
    await settle();
    expect(alertSpy).toHaveBeenCalledWith('Google title', 'Google message');
  });

  it('clears an earlier inline failure when a new attempt starts', async () => {
    mockSignIn.mockResolvedValueOnce({ signedIn: false });
    await render(<SignInScreen />);
    await tapGoogle();
    expect(screen.getByText(SIGN_IN_FAILED)).toBeTruthy();

    mockSignIn.mockRejectedValueOnce(new guard.SignInSupersededError());
    await tapGoogle();
    expect(screen.queryByText(SIGN_IN_FAILED)).toBeNull();
  });
});
