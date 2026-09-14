import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import RemindersScreen from '../../../../app/settings/reminders';
import { applyReminders } from '../../../services/reminderActivation';
import { getReminders } from '../../../services/reminderPreferences';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../../services/reminderActivation', () => ({ applyReminders: jest.fn() }));
jest.mock('../../../services/reminderPreferences', () => {
  const actual = jest.requireActual('../../../services/reminderPreferences');
  return { ...actual, getReminders: jest.fn() };
});

const mockApply = applyReminders as jest.Mock;
const mockGet = getReminders as jest.Mock;
const OFF = { enabled: false, hour: 8, minute: 0, weekdays: 0b11111 };

const reminderSwitch = () => screen.getByRole('switch', { name: 'Enable reminders' });

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(OFF);
});

describe('RemindersScreen', () => {
  it('names the switch and turns reminders on when the save succeeds', async () => {
    mockApply.mockResolvedValue(true);
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(mockApply).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })));
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rolls the switch back and explains under the card when saving fails', async () => {
    mockApply.mockRejectedValue(new Error('disk full'));
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(screen.getByText(/Couldn’t save your reminder settings/)).toBeTruthy());
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: false });
  });

  it('keeps the saved choice but says so when scheduling fails', async () => {
    mockApply.mockResolvedValue(false);
    await render(<RemindersScreen />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    await fireEvent.press(reminderSwitch());

    await waitFor(() => expect(screen.getByText(/couldn’t be scheduled/)).toBeTruthy());
    expect(reminderSwitch().props.accessibilityState).toEqual({ checked: true });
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
