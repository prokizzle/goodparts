import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import ExportScreen from '../../../../app/settings/export';
import { fetchAccountExport } from '../../../supabase/accountExport';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  cacheDirectory: null,
  writeAsStringAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../supabase/accountExport', () => ({ fetchAccountExport: jest.fn() }));
const mockStore = { uid: 'anonymous-user' as string | null };
jest.mock('../../../store/journalStore', () => {
  const store = jest.fn((selector: (s: unknown) => unknown) => selector(mockStore)) as jest.Mock & {
    getState: () => unknown;
  };
  store.getState = () => mockStore;
  return { useJournalStore: store };
});
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const mockWrite = FileSystem.writeAsStringAsync as jest.Mock;
const mockFetch = fetchAccountExport as jest.Mock;
const mockDelete = FileSystem.deleteAsync as jest.Mock;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const DOCUMENT = { format: 'goodparts-account-export', format_version: 1, account: { id: 'anonymous-user' }, entries: [{}, {}] };

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.uid = 'anonymous-user';
  mockFetch.mockResolvedValue({ ok: true, document: DOCUMENT });
  jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
});

describe('ExportScreen', () => {
  it('describes the whole server account, not what the app has loaded', async () => {
    await render(<ExportScreen />);
    expect(screen.getByText('Your account from our servers, as JSON')).toBeTruthy();
    expect(screen.getByText('Entries and transcripts')).toBeTruthy();
    expect(screen.getByText('BecomingOne and Simple Rituals history')).toBeTruthy();
    expect(screen.queryByText(/Older or unloaded records may be missing/)).toBeNull();
    expect(screen.getByText(/Not included: our internal processing records, billing system records, search data built from your entries, notification tokens for your devices, audio recordings, and fields only our staff can see\./)).toBeTruthy();
  });

  it('writes the server document for the signed-in account, unchanged', async () => {
    await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));

    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
    expect(mockFetch).toHaveBeenCalledWith('anonymous-user');
    expect(mockWrite.mock.calls[0][0]).toBe('file:///docs/goodparts-export.json');
    expect(JSON.parse(mockWrite.mock.calls[0][1])).toEqual(DOCUMENT);
    // The account did not change, so the file is kept for the share sheet.
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('shows a download failure inline with its own message and writes nothing', async () => {
    mockFetch.mockResolvedValue({ ok: false, failure: 'unavailable' });
    await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));

    await waitFor(() => expect(screen.getByText(/isn’t available yet/)).toBeTruthy());
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('asks for a server account when the device has none, without calling the server', async () => {
    mockStore.uid = null;
    await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));

    await waitFor(() => expect(screen.getByText(/isn’t connected to your account/)).toBeTruthy());
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('shows a failed file write inline next to the button with a Retry', async () => {
    mockWrite.mockRejectedValue(new Error('disk full'));
    await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));

    await waitFor(() => expect(screen.getByText(/could not create the export file/)).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(2));
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('writes and shares nothing when the account changes while the export is downloading', async () => {
    const pending = deferred<unknown>();
    mockFetch.mockReturnValue(pending.promise);
    const view = await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));
    expect(mockFetch).toHaveBeenCalledWith('anonymous-user');
    mockStore.uid = 'signed-in-user';
    await view.rerender(<ExportScreen />);
    await act(async () => { pending.resolve({ ok: true, document: DOCUMENT }); });

    await waitFor(() => expect(screen.queryByTestId('export-busy')).toBeNull());
    expect(mockWrite).not.toHaveBeenCalled();
    expect(Share.share).not.toHaveBeenCalled();
    expect(screen.queryByText(/Export failed/)).toBeNull();
  });

  it('deletes the file and shares nothing when the account changes while the file is being written', async () => {
    const writing = deferred<void>();
    mockWrite.mockReturnValue(writing.promise);
    const view = await render(<ExportScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Export your data' }));
    await waitFor(() => expect(mockWrite).toHaveBeenCalledTimes(1));
    mockStore.uid = 'signed-in-user';
    await view.rerender(<ExportScreen />);
    await act(async () => { writing.resolve(); });

    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('file:///docs/goodparts-export.json', { idempotent: true }));
    expect(Share.share).not.toHaveBeenCalled();
  });
});
