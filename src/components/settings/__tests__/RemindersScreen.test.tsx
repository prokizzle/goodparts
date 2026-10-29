import React from 'react';
import { AppState, Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import RemindersScreen from '../../../../app/settings/reminders';
import { applyReminders } from '../../../services/reminderActivation';
import { getReminders } from '../../../services/reminderPreferences';
import {
  ensureNotificationAccess,
  readNotificationAccess,
  REMINDERS_ASKABLE_MESSAGE,
  REMINDERS_BLOCKED_MESSAGE,
} from '../../../services/notificationPermission';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// GOO-603: the look-back row reads the account; its own test covers it.
jest.mock('../LookBackPushRow', () => ({ LookBackPushRow: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../../services/reminderActivation', () => ({ applyReminders: jest.fn() }));
jest.mock('../../../services/notificationPermission', () => ({
  ...jest.requireActual('../../../services/notificationPermission'),
  readNotificationAccess: jest.fn(),
  ensureNotificationAccess: jest.fn(),
}));
jest.mock('../../../services/reminderPreferences', () => {
  const actual = jest.requireActual('../../../services/reminderPreferences');
  return { ...actual, getReminders: jest.fn() };
});

const mockApply = applyReminders as jest.Mock;
const mockGet = getReminders as jest.Mock;
const mockRead = readNotificationAccess as jest.Mock;
const mockEnsure = ensureNotificationAccess as jest.Mock;
let appStateListener: ((state: string) => void) | null = null;
const OFF = { enabled: false, hour: 8, minute: 0, weekdays: 0b11111 };

// Not the default (7:30, Mon-Fri, off), so a change built from the default is visible.
const STORED = { enabled: true, hour: 21, minute: 15, weekdays: 0b1000001 };

const reminderSwitch = () => screen.getByRole('switch', { name: 'Enable reminders' });

/** Holds the stored-reminders read open, so a test can act before it lands. */
function heldRead(): (prefs: typeof STORED) => void {
  let land: (prefs: typeof STORED) => void = () => {};
  mockGet.mockImplementationOnce(() => new Promise((r) => { land = r; }));
  return (prefs) => land(prefs);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(OFF);
  mockRead.mockResolvedValue('granted');
  mockEnsure.mockResolvedValue(true);
  appStateListener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    appStateListener = listener as (state: string) => void;
    return { remove: jest.fn() } as never;
  });
});

describe('RemindersScreen', () => {
  it('names the switch and turns reminders on when the save succeeds', async () => {
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })));
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true, disabled: false });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rolls the switch back and explains under the card when saving fails', async () => {
    mockApply.mockRejectedValue(new Error('disk full'));
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(screen.getByText(/Couldn’t save your reminder settings/)).toBeTruthy());
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: false, disabled: false });
  });

  it('keeps the saved choice but says so when scheduling fails', async () => {
    mockApply.mockResolvedValue(false);
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(screen.getByText(/couldn’t be scheduled/)).toBeTruthy());
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true, disabled: false });
  });

  it('runs rapid changes one after another, so the newest apply finishes last', async () => {
    mockGet.mockResolvedValue({ ...OFF, enabled: true });
    let finishFirst: (v: boolean) => void = () => {};
    mockApply
      .mockImplementationOnce(() => new Promise<boolean>((r) => { finishFirst = r; }))
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValue(true);
    await render(<RemindersScreen />);
    await screen.findByText('08');

    await fireEvent.press(screen.getByRole('button', { name: 'Increase hour' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Increase hour' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Increase hour' }));
    // The second and third wait for the first to settle rather than interleaving with it.
    expect(mockApply).toHaveBeenCalledTimes(1);

    await act(async () => finishFirst(true));
    await waitFor(() => expect(mockApply).toHaveBeenCalledTimes(3));
    expect(mockApply.mock.calls.map(([p]) => p.hour)).toEqual([9, 10, 11]);
    // A failed middle apply neither wedges the chain nor reports over the newest choice.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('11')).toBeTruthy();
  });

  it('reports a failed load instead of swallowing it', async () => {
    mockGet.mockRejectedValue(new Error('read failed'));
    await render(<RemindersScreen />);
    await waitFor(() => expect(screen.getByText('Couldn’t load your reminder settings.')).toBeTruthy());
  });

  // Copilot on PR #382: a change made before the stored reminders loaded was persisted, then the
  // read landed and put its older value on screen. The change was also built from the defaults,
  // so it replaced the stored time and days with 7:30 Mon-Fri.
  it('ignores a change before the stored reminders load, then shows and edits the stored ones', async () => {
    const land = heldRead();
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: false, disabled: true });

    await fireEvent.press(reminderSwitch());
    expect(mockApply).not.toHaveBeenCalled();

    await act(async () => land(STORED));
    expect(await screen.findByText('21')).toBeTruthy();
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true, disabled: false });

    await fireEvent.press(screen.getByRole('button', { name: 'Increase hour' }));
    await waitFor(() => expect(mockApply).toHaveBeenCalledWith({ ...STORED, hour: 22 }));
    expect(mockApply).toHaveBeenCalledTimes(1);
  });

  // The other half of the same finding: a failed save rolls back to saved.current, which has to
  // be what storage holds. Here the apply mock is the storage. The mocks let the tap's save settle
  // before the read, an order the app's serial AsyncStorage does not produce; this pins that the
  // tap is not taken at all, so the order cannot matter.
  it('rolls a failed save back to what storage holds when the load landed after a tap', async () => {
    let stored = STORED;
    mockApply.mockImplementation(async (prefs: typeof STORED) => {
      stored = prefs;
      return true;
    });
    const land = heldRead();
    await render(<RemindersScreen />);
    await fireEvent.press(reminderSwitch());
    await act(async () => land(STORED));
    await screen.findByText('21');

    mockApply.mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(screen.getByRole('button', { name: 'Increase hour' }));

    await waitFor(() => expect(screen.getByText(/Couldn’t save your reminder settings/)).toBeTruthy());
    expect(screen.getByText(String(stored.hour).padStart(2, '0'))).toBeTruthy();
    expect(stored).toEqual(STORED);
  });

  // A read that failed has settled too; the screen must not stay locked out of its controls.
  it('still lets the user turn reminders on when the stored ones could not be read', async () => {
    mockGet.mockRejectedValue(new Error('read failed'));
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await waitFor(() => expect(screen.getByText('Couldn’t load your reminder settings.')).toBeTruthy());

    await fireEvent.press(reminderSwitch());
    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })));
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true, disabled: false });
  });

  it('shows the time in tabular figures and steps the hour', async () => {
    mockGet.mockResolvedValue({ ...OFF, enabled: true });
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    const hour = await screen.findByText('08');
    expect([hour.props.style].flat(3)).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontVariant: ['tabular-nums'] })]),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Increase hour' }));
    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(expect.objectContaining({ hour: 9 })));
  });
});

describe('RemindersScreen notification permission (GOO-532)', () => {
  it('asks before turning reminders on, and stays off with a Settings row when refused', async () => {
    mockEnsure.mockResolvedValue(false);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await screen.findByText(REMINDERS_BLOCKED_MESSAGE);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(mockApply).not.toHaveBeenCalled();
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: false, disabled: false });

    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('does not ask when turning reminders off', async () => {
    mockGet.mockResolvedValue(STORED);
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await screen.findByText('21');

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(expect.objectContaining({ enabled: false })));
    expect(mockEnsure).not.toHaveBeenCalled();
  });

  it('shows the Settings row on open when reminders are on but notifications are blocked', async () => {
    mockGet.mockResolvedValue(STORED);
    mockRead.mockResolvedValue('blocked');
    await render(<RemindersScreen />);

    await screen.findByText(REMINDERS_BLOCKED_MESSAGE);
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true, disabled: false });
  });

  it('offers the prompt for reminders that are on but never allowed, and re-applies once allowed', async () => {
    mockGet.mockResolvedValue(STORED);
    mockRead.mockResolvedValue('askable');
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await screen.findByText(REMINDERS_ASKABLE_MESSAGE);

    await fireEvent.press(screen.getByRole('button', { name: 'Allow notifications' }));

    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(STORED));
    expect(screen.queryByText(REMINDERS_ASKABLE_MESSAGE)).toBeNull();
  });

  it('keeps pointing at Settings when the prompt is refused', async () => {
    mockGet.mockResolvedValue(STORED);
    mockRead.mockResolvedValue('askable');
    mockEnsure.mockResolvedValue(false);
    await render(<RemindersScreen />);
    await screen.findByText(REMINDERS_ASKABLE_MESSAGE);

    await fireEvent.press(screen.getByRole('button', { name: 'Allow notifications' }));

    await screen.findByText(REMINDERS_BLOCKED_MESSAGE);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('clears the row and re-applies the schedule on return from Settings with notifications allowed', async () => {
    mockGet.mockResolvedValue(STORED);
    mockRead.mockResolvedValueOnce('blocked').mockResolvedValue('granted');
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await screen.findByText(REMINDERS_BLOCKED_MESSAGE);

    await act(async () => {
      appStateListener?.('background');
      appStateListener?.('active');
    });

    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(STORED));
    expect(screen.queryByText(REMINDERS_BLOCKED_MESSAGE)).toBeNull();
  });

  it('only clears the row on return when reminders were left off', async () => {
    mockEnsure.mockResolvedValue(false);
    mockRead.mockResolvedValue('granted');
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    await fireEvent.press(reminderSwitch());
    await screen.findByText(REMINDERS_BLOCKED_MESSAGE);

    await act(async () => {
      appStateListener?.('active');
    });

    await waitFor(() => expect(screen.queryByText(REMINDERS_BLOCKED_MESSAGE)).toBeNull());
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('says so when the permission check itself fails', async () => {
    mockEnsure.mockRejectedValue(new Error('native module missing'));
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await screen.findByText(/Couldn’t check notification permission/);
    expect(mockApply).not.toHaveBeenCalled();
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: false, disabled: false });
  });
});

describe('RemindersScreen, the question in reminders (GOO-585)', () => {
  const questionSwitch = () => screen.getByRole('switch', { name: 'Show the question in reminders' });

  it('offers it only while reminders are on, off until chosen', async () => {
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(screen.queryByRole('switch', { name: 'Show the question in reminders' })).toBeNull();

    mockGet.mockResolvedValue({ ...STORED });
    await screen.rerender(<RemindersScreen key="on" />);
    await waitFor(() => expect(questionSwitch()).toBeTruthy());
    expect(questionSwitch().props.accessibilityState).toEqual({ checked: false, disabled: false });
    expect(screen.getByText(/anyone who can see your phone’s screen can read it/i)).toBeTruthy();
  });

  it('turns it on and off through the same save as the rest of the schedule', async () => {
    mockGet.mockResolvedValue({ ...STORED });
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await waitFor(() => expect(questionSwitch()).toBeTruthy());

    await fireEvent.press(questionSwitch());
    await waitFor(() => expect(mockApply).toHaveBeenCalledWith({ ...STORED, showQuestion: true }));
    expect(questionSwitch().props.accessibilityState).toEqual({ checked: true, disabled: false });

    await fireEvent.press(questionSwitch());
    await waitFor(() => expect(mockApply).toHaveBeenLastCalledWith({ ...STORED, showQuestion: false }));
  });
});
