import React from 'react';
import { Appearance, Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider, useTheme } from '../ThemeContext';
import { getAppearance } from '../../services/appearancePreferences';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('../../services/appearancePreferences', () => ({
  ...jest.requireActual('../../services/appearancePreferences'),
  getAppearance: jest.fn(),
  setThemeScheme: jest.fn(() => Promise.resolve()),
  setTextSize: jest.fn(() => Promise.resolve()),
}));

const mockGet = getAppearance as jest.Mock;

function Probe() {
  const { scheme, setScheme } = useTheme();
  return (
    <>
      <Text>{`scheme ${scheme}`}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="System" onPress={() => setScheme('system')} />
      <Pressable accessibilityRole="button" accessibilityLabel="Light" onPress={() => setScheme('light')} />
    </>
  );
}

// goodparts-3vp (HIG-05): the in-app override reaches system UI through Appearance, so an alert
// shown in the app's Dark mode on a light device is dark too.
describe('ThemeProvider appearance override', () => {
  let set: jest.SpyInstance;
  beforeEach(() => {
    set = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
  });
  afterEach(() => set.mockRestore());

  it('applies the stored choice once it loads, then each change, with System cleared', async () => {
    mockGet.mockResolvedValue({ scheme: 'dark', textSize: 'medium' });
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await screen.findByText('scheme dark');
    expect(set.mock.calls).toEqual([['dark']]);

    await fireEvent.press(screen.getByRole('button', { name: 'System' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Light' }));
    expect(set.mock.calls).toEqual([['dark'], ['unspecified'], ['light']]);
    expect(screen.getByText('scheme light')).toBeTruthy();
  });

  it('does not let a late load undo a choice made first', async () => {
    let land: (prefs: { scheme: string; textSize: string }) => void = () => {};
    mockGet.mockImplementation(() => new Promise((r) => { land = r; }));
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Light' }));
    await act(async () => land({ scheme: 'dark', textSize: 'medium' }));
    expect(set.mock.calls).toEqual([['light']]);
    expect(screen.getByText('scheme light')).toBeTruthy();
  });
});
