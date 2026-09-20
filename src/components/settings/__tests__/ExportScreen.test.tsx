import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as FileSystem from 'expo-file-system/legacy';

import ExportScreen from '../../../../app/settings/export';
import { useJournalStore } from '../../../store/journalStore';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  cacheDirectory: null,
  writeAsStringAsync: jest.fn(),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../store/journalStore', () => {
  const state = { uid: 'anonymous-user', entries: [{}, {}], parts: [{}], mentions: [], insights: [] };
  const store = jest.fn((selector: (s: unknown) => unknown) => selector(state)) as jest.Mock & {
    getState: () => unknown;
  };
  store.getState = () => state;
  return { useJournalStore: store };
});
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const mockWrite = FileSystem.writeAsStringAsync as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('ExportScreen', () => {
  it('renders counts in tabular figures', async () => {
    await render(<ExportScreen />);
    expect(useJournalStore).toHaveBeenCalled();
    expect(screen.getByText('Currently loaded data, as JSON')).toBeTruthy();
    expect(screen.getByText(/Older or unloaded records may be missing/)).toBeTruthy();
    expect(screen.queryByText('Everything, as JSON')).toBeNull();
    expect([screen.getByText('2 entries').props.style].flat(3)).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontVariant: ['tabular-nums'] })]),
    );
  });

  it('shows a failed export inline next to the button with a Retry', async () => {
    mockWrite.mockRejectedValue(new Error('disk full'));
    await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));

    await waitFor(() => expect(screen.getByText(/could not create the export file/)).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(2));
    expect(JSON.parse(mockWrite.mock.calls[0][1])).toMatchObject({ uid: 'anonymous-user', scope: 'loaded-data', entries: [{}, {}] });
  });
});
