import React, { useLayoutEffect } from 'react';
import { AccessibilityInfo, AppState, Platform, Text, type AppStateStatus } from 'react-native';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';

import { AppLockGate } from '../AppLockGate';
import { duringPermissionPrompt } from '../../services/permissionPromptState';
import { getAppLock } from '../../services/appLockPreferences';
import {
  adoptLiveRecording,
  stopRecording,
  type RecordingState,
  type StartRecordingCallbacks,
} from '../../services/recording';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../services/recording', () => ({
  adoptLiveRecording: jest.fn(() => null),
  stopRecording: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(),
  isEnrolledAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

jest.mock('../../services/appLockPreferences', () => ({
  getAppLock: jest.fn(() => Promise.resolve({ enabled: true })),
  onAppLockChange: jest.fn(() => () => {}),
}));

jest.mock('../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual<typeof import('../../design-tokens/colors')>(
    '../../design-tokens/colors',
  );
  const { makeTypography } = jest.requireActual<typeof import('../../design-tokens/typography')>(
    '../../design-tokens/typography',
  );
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});

jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const auth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;
const adopt = adoptLiveRecording as jest.Mock;
const getAppLockMock = getAppLock as jest.Mock;
const stop = stopRecording as jest.Mock;
const FAILED = "Couldn't unlock. Try again.";
const SAVED = 'Recording saved. It will appear in your journal after you unlock.';

beforeEach(() => {
  jest.clearAllMocks();
  auth.hasHardwareAsync.mockResolvedValue(true);
  auth.isEnrolledAsync.mockResolvedValue(true);
  adopt.mockReturnValue(null);
  stop.mockImplementation(() => Promise.resolve(null));
});

async function renderLocked() {
  await render(
    <AppLockGate>
      <Text>journal</Text>
    </AppLockGate>,
  );
  await waitFor(() => expect(screen.getByText('GoodParts is locked')).toBeTruthy());
}

describe('AppLockGate', () => {
  it('unlocks on a successful prompt', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: true });
    await render(
      <AppLockGate>
        <Text>journal</Text>
      </AppLockGate>,
    );
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
  });

  it('says the prompt was cancelled, next to Unlock, instead of showing nothing', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(/Unlock was cancelled/)).toBeTruthy());
  });

  // goodparts-rmr (A11Y-06): the message is an InlineError, which speaks itself on iOS, where
  // VoiceOver reads neither its alert role nor its live region.
  it('speaks a failed unlock to VoiceOver', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear();
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'authentication_failed' } as never);
    await renderLocked();
    await waitFor(() => expect(announce).toHaveBeenCalledWith(FAILED));
    announce.mockRestore();
    os.restore();
  });

  // A cancel echoes the user's own dismissal; spoken, it would cut off a failed take's
  // announcement on the same return (GOO-738).
  it('does not speak a cancelled unlock on iOS', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear();
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(/Unlock was cancelled/)).toBeTruthy());
    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
    os.restore();
  });

  it('shows a failure message when authentication fails', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'authentication_failed' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(FAILED)).toBeTruthy());
  });

  it('shows a failure message when the prompt throws', async () => {
    auth.authenticateAsync.mockRejectedValue(new Error('boom'));
    await renderLocked();
    await waitFor(() => expect(screen.getByText(FAILED)).toBeTruthy());
  });

  it('clears the message as soon as the user retries', async () => {
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'authentication_failed' } as never);
    await renderLocked();
    await waitFor(() => expect(screen.getByText(FAILED)).toBeTruthy());

    // Hold the retry prompt open so the clear-on-start is observed before it settles.
    // RNTL v14's press awaits the handler, so it is resolved before the press is awaited.
    let settle: (v: { success: boolean }) => void = () => {};
    auth.authenticateAsync.mockReturnValueOnce(
      new Promise((resolve) => {
        settle = resolve;
      }) as never,
    );
    const pressed = fireEvent.press(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
    settle({ success: true });
    await pressed;
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
  });
});

describe('AppLockGate with a take still running behind the lock (GOO-738)', () => {
  let appStateListeners: ((state: AppStateStatus) => void)[] = [];
  const providerEmit = jest.fn();
  const providerCallbacks: StartRecordingCallbacks = {};

  /** Stands in for RecordingProvider: it takes a live take over in a layout effect on mount. */
  function Journal() {
    useLayoutEffect(() => {
      adoptLiveRecording(providerEmit, providerCallbacks);
    }, []);
    return <Text>journal</Text>;
  }

  let os: jest.ReplaceProperty<typeof Platform.OS>;
  let announce: jest.SpyInstance;
  // The RN mock's currentState is a jest.fn, never 'active'; RN sets it before calling listeners.
  const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
  let appNow: AppStateStatus = 'active';

  beforeEach(() => {
    appStateListeners = [];
    appNow = 'active';
    Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appNow });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      appStateListeners.push(listener);
      return { remove: jest.fn() } as never;
    });
    os = jest.replaceProperty(Platform, 'OS', 'android');
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(AppState, 'currentState', originalCurrentState);
  });

  const changeAppState = (state: AppStateStatus) => act(async () => {
    appNow = state;
    appStateListeners.forEach((listener) => listener(state));
  });
  const unlockButton = () => screen.getByRole('button', { name: /Unlock/ });
  /** The handler and callbacks the lock screen took the take over with. */
  function rowAdoption(): { emit: (s: Partial<RecordingState>) => void; callbacks: StartRecordingCallbacks } {
    const call = adopt.mock.calls.find(([emit]) => emit !== providerEmit);
    if (!call) throw new Error('the lock screen never took the take over');
    return { emit: call[0], callbacks: call[1] };
  }

  /** Unlocked with a take running, then the app leaves, comes back, and the unlock is cancelled. */
  async function lockMidTake(live: Partial<RecordingState> = { isRecording: true, duration: 252 }) {
    auth.authenticateAsync.mockResolvedValueOnce({ success: true });
    await render(<AppLockGate><Journal /></AppLockGate>);
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());

    adopt.mockReturnValue(live);
    await changeAppState('background');
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
    await changeAppState('active');
    await waitFor(() => expect(screen.getByText(/Unlock was cancelled/)).toBeTruthy());
  }

  it('offers Stop and save after a cancelled unlock, with nothing of the journal behind it', async () => {
    await lockMidTake();
    expect(screen.queryByText('journal')).toBeNull();
    expect(screen.getByText('4:12')).toBeTruthy();
    expect(screen.getByLabelText('Recording in progress, 4:12.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Stop and save recording' }));
    expect(stop).toHaveBeenCalledWith(rowAdoption().emit);
    // A failed save shows only here, so an unlock must wait for the save to settle.
    expect(unlockButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Saving recording' })).toBeDisabled();
    // The mic is off now: the row must not still claim to be recording.
    expect(screen.getByLabelText('Recording stopped at 4:12. Saving.')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();

    await act(async () => rowAdoption().callbacks.onSaveSettled?.(null, true));
    expect(screen.getByText(SAVED)).toBeTruthy();
    // The confirmation replaced the button the user pressed, so it is spoken.
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(SAVED);
    expect(screen.queryByRole('button', { name: /recording/ })).toBeNull();
    expect(unlockButton()).toBeEnabled();
  });

  it('does not prompt on a return to the app while the stopped take is saving', async () => {
    await lockMidTake();
    await fireEvent.press(screen.getByRole('button', { name: 'Stop and save recording' }));
    const prompts = auth.authenticateAsync.mock.calls.length;
    await changeAppState('background');
    await changeAppState('active');
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(prompts);
    expect(screen.getByRole('button', { name: 'Saving recording' })).toBeTruthy();
  });

  it('shows why a take stopped on its own while locked', async () => {
    await lockMidTake();
    const { emit, callbacks } = rowAdoption();
    await act(async () => {
      emit({ isRecording: false, isTranscribing: false });
      callbacks.onSaveSettled?.(null, true);
      callbacks.onAutoStop?.(null, 'capped', true);
    });
    expect(screen.getByText('Recording stopped at the 30 minute limit.')).toBeTruthy();
    expect(screen.getByText(SAVED)).toBeTruthy();
  });

  async function failSave() {
    await fireEvent.press(screen.getByRole('button', { name: 'Stop and save recording' }));
    await settleFailed();
  }

  async function settleFailed() {
    const { emit, callbacks } = rowAdoption();
    await act(async () => {
      emit({ error: 'Could not save your recording. Try again.' });
      callbacks.onSaveSettled?.(null, false);
    });
  }

  it('keeps a failed save on screen, speaks it once, and lets the user unlock once it has settled', async () => {
    await lockMidTake();
    await failSave();
    expect(screen.getByText('Could not save your recording. Try again.')).toBeTruthy();
    expect(unlockButton()).toBeEnabled();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Could not save your recording. Try again.');
  });

  it('speaks a failed save on iOS too', async () => {
    os.replaceValue('ios');
    await lockMidTake();
    await failSave();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Could not save your recording. Try again.');
  });

  // GOO-753: an Android take keeps saving after the app leaves, and a live region would read its
  // failure into the background, where no one hears it.
  it.each(['android', 'ios'] as const)(
    'on %s, speaks a failure that settles while the app is away only once it comes back',
    async (platform) => {
      os.replaceValue(platform);
      await lockMidTake();
      await fireEvent.press(screen.getByRole('button', { name: 'Stop and save recording' }));
      await changeAppState('background');
      await settleFailed();
      expect(screen.getByText('Could not save your recording. Try again.')).toBeTruthy();
      expect(announce).not.toHaveBeenCalled();

      auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
      await changeAppState('active');
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith('Could not save your recording. Try again.');
      await changeAppState('background');
      auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
      await changeAppState('active');
      expect(announce).toHaveBeenCalledTimes(1);
    },
  );

  it('offers Cancel while the mic is still opening, since stopping then saves nothing', async () => {
    await lockMidTake({ isRecording: false, duration: 0 });
    expect(screen.getByLabelText('Opening the mic. Please wait before speaking.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel recording' }));
    expect(stop).toHaveBeenCalledTimes(1);
    // Cancelling saves nothing, so Unlock stays available.
    expect(unlockButton()).toBeEnabled();
    await act(async () => rowAdoption().emit({ isRecording: false }));
    expect(screen.queryByRole('button', { name: /recording/ })).toBeNull();
  });

  it('shows no recording row when no take is running', async () => {
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' } as never);
    await renderLocked();
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('hands a live take back to the journal on unlock, without stopping it', async () => {
    await lockMidTake();
    expect(screen.getByRole('button', { name: 'Stop and save recording' })).toBeTruthy();

    adopt.mockClear();
    auth.authenticateAsync.mockResolvedValueOnce({ success: true });
    await fireEvent.press(unlockButton());
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
    await act(async () => {}); // flush the removed lock screen's passive cleanups

    // The take has one UI box and the last adoption wins: it must be the journal's, or its
    // sheet would freeze with no stop control (GOO-729).
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenLastCalledWith(providerEmit, providerCallbacks);
    expect(stop).not.toHaveBeenCalled();
  });

  it('never takes the take back when a lock-screen stop settles after the unlock', async () => {
    let settleStop!: () => void;
    stop.mockImplementation(() => new Promise<null>((resolve) => { settleStop = () => resolve(null); }));
    await lockMidTake();
    await fireEvent.press(screen.getByRole('button', { name: 'Stop and save recording' }));
    await act(async () => rowAdoption().callbacks.onSaveSettled?.(null, true));

    // Its save has settled, but stopRecording's own promise resolves only after the unlock.
    adopt.mockClear();
    adopt.mockReturnValue(null);
    auth.authenticateAsync.mockResolvedValueOnce({ success: true });
    await fireEvent.press(unlockButton());
    await waitFor(() => expect(screen.getByText('journal')).toBeTruthy());
    await act(async () => settleStop());

    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenLastCalledWith(providerEmit, providerCallbacks);
  });
});

// GOO-1108: the Face ID prompt that turns App lock on reports `inactive`. Asked again once the lock
// was already on, it locked the app behind its own dialog and unmounted onboarding. The skip must not
// fail open: a real leave during the dialog still locks, and a dialog that never settles expires.
describe('AppLockGate while one of the app\'s own permission prompts is open', () => {
  let listeners: ((state: AppStateStatus) => void)[] = [];
  let now = 1_000_000;

  beforeEach(() => {
    listeners = [];
    // Forward between tests: the stuck dialog below stays open in the module for good.
    now += 10_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() } as never;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  const emit = (state: AppStateStatus) => act(async () => {
    for (const listener of listeners) listener(state);
  });

  async function renderUnlocked() {
    auth.authenticateAsync.mockResolvedValueOnce({ success: true });
    await render(<AppLockGate><Text>onboarding</Text></AppLockGate>);
    await waitFor(() => expect(screen.getByText('onboarding')).toBeTruthy());
  }

  /** A dialog held open until the returned settle is called. */
  function openPrompt(): () => Promise<void> {
    let settle: () => void = () => {};
    const prompt = duringPermissionPrompt(() => new Promise<void>((resolve) => { settle = resolve; }));
    return () => act(async () => {
      settle();
      await prompt;
    });
  }

  it('does not lock behind the dialog, which iOS reports as `inactive`', async () => {
    await renderUnlocked();
    const settle = openPrompt();
    await emit('inactive');
    now += 5_000;
    await emit('active');
    await settle();
    expect(screen.getByText('onboarding')).toBeTruthy();
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
  });

  it('locks on return when the person left the app during the dialog (Home during an alert)', async () => {
    await renderUnlocked();
    const settle = openPrompt();
    await emit('inactive');
    await emit('background');
    expect(screen.getByText('onboarding')).toBeTruthy();
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
    await emit('active');
    await waitFor(() => expect(screen.getByText('GoodParts is locked')).toBeTruthy());
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(2);
    await settle();
  });

  // Android reports its own permission dialog as `background`: locking on it would unmount the
  // screen that asked, the GOO-1108 bug again. There only time away counts.
  it('on Android, does not lock for the dialog\'s own `background`', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderUnlocked();
    const settle = openPrompt();
    await emit('background');
    now += 5_000;
    await emit('active');
    await settle();
    expect(screen.getByText('onboarding')).toBeTruthy();
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
  });

  it('on Android, locks on return after a long absence during the dialog', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderUnlocked();
    const settle = openPrompt();
    await emit('background');
    now += 31_000;
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
    await emit('active');
    await waitFor(() => expect(screen.getByText('GoodParts is locked')).toBeTruthy());
    await settle();
  });

  it('locks on return when the app was away too long, even with no `background`', async () => {
    await renderUnlocked();
    const settle = openPrompt();
    await emit('inactive');
    now += 31_000;
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
    await emit('active');
    await waitFor(() => expect(screen.getByText('GoodParts is locked')).toBeTruthy());
    await settle();
  });

  it('stops skipping once a dialog has been open past its deadline, so a stuck request cannot hold the lock off', async () => {
    await renderUnlocked();
    openPrompt(); // never settles
    now += 61_000;
    await emit('inactive');
    expect(screen.getByText('GoodParts is locked')).toBeTruthy();
  });

  it('locks again on leaving the app once the dialog has settled', async () => {
    await renderUnlocked();
    await openPrompt()();
    await emit('background');
    expect(screen.getByText('GoodParts is locked')).toBeTruthy();
  });

  it('keeps a pending lock when the preference cannot be read on return', async () => {
    await renderUnlocked();
    const settle = openPrompt();
    await emit('background');
    getAppLockMock.mockRejectedValueOnce(new Error('read failed'));
    auth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' } as never);
    await emit('active');
    await waitFor(() => expect(screen.getByText('GoodParts is locked')).toBeTruthy());
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(2);
    await settle();
  });

  it('drops a pending lock when App lock was turned off while away', async () => {
    await renderUnlocked();
    const settle = openPrompt();
    await emit('background');
    getAppLockMock.mockResolvedValueOnce({ enabled: false });
    await emit('active');
    await settle();
    expect(screen.getByText('onboarding')).toBeTruthy();
    expect(auth.authenticateAsync).toHaveBeenCalledTimes(1);
  });
});
