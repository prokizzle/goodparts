import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ReadPromptsAloudSettingsScreen from '../../../../app/settings/read-prompts-aloud';
import {
  loadReadPromptsAloudPreference,
  setReadPromptsAloudEnabled,
} from '../../../services/readPromptsAloudPreference';

jest.mock('../../../services/readPromptsAloudPreference', () => ({
  loadReadPromptsAloudPreference: jest.fn(),
  setReadPromptsAloudEnabled: jest.fn(),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../SettingsScreen', () => {
  const { View } = jest.requireActual('react-native');
  const Pass = ({ children }: { children: React.ReactNode }) => <View>{children}</View>;
  return { SettingsScreen: Pass, SettingsCard: Pass };
});

const load = loadReadPromptsAloudPreference as jest.Mock;
const save = setReadPromptsAloudEnabled as jest.Mock;
const toggle = () => screen.getByLabelText('Read prompts aloud');

async function renderScreen() {
  await render(<ReadPromptsAloudSettingsScreen />);
  await act(async () => {});
}

beforeEach(() => {
  load.mockReset();
  save.mockReset();
});

it('shows the stored setting and saves a change', async () => {
  load.mockResolvedValue(false);
  save.mockResolvedValue(undefined);
  await renderScreen();
  expect(toggle().props.value).toBe(false);
  await fireEvent(toggle(), 'valueChange', true);
  expect(save).toHaveBeenCalledWith(true);
  expect(toggle().props.value).toBe(true);
  await fireEvent.press(screen.getByText('Read prompts aloud'));
  expect(save).toHaveBeenLastCalledWith(false);
});

it('says so when the setting cannot be loaded or saved, and keeps the old value', async () => {
  load.mockRejectedValue(new Error('storage'));
  await renderScreen();
  expect(screen.getByText('Couldn’t load your Read prompts aloud setting.')).toBeTruthy();
  save.mockRejectedValue(new Error('storage'));
  await fireEvent(toggle(), 'valueChange', true);
  expect(screen.getByText('Couldn’t save your Read prompts aloud setting. Please try again.')).toBeTruthy();
  expect(toggle().props.value).toBe(false);
});
