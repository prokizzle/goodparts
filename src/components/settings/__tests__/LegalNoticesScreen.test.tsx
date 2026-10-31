import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import LegalNoticesScreen from '../../../../app/settings/legal-notices';
import { getAccount, type Account } from '../../../services/accountAuth';
import { LEGAL_NOTICES_BULLET, LEGAL_NOTICES_DISCLOSURE_LINES } from '../../../services/legalNoticesDisclosure';
import {
  clearNoticeContact,
  loadNoticeContact,
  saveNoticeContact,
  signInEmail,
} from '../../../supabase/journal';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/accountAuth', () => ({ getAccount: jest.fn() }));
jest.mock('../../../supabase/journal', () => ({
  loadNoticeContact: jest.fn(),
  signInEmail: jest.fn(),
  saveNoticeContact: jest.fn(),
  clearNoticeContact: jest.fn(),
}));
const mockStore = { uid: 'store-uid-1' };
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: { uid: string }) => unknown) => selector(mockStore),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = '33333333-3333-4333-8333-333333333333';
const ACCOUNT: Account = { signedIn: true, provider: 'apple', name: 'Sam', uid: UID };
const SAVED = { email: 'sam@test.dev', version: '2026-10-30', setAt: '2026-10-31T00:00:00Z' };

const mockGetAccount = getAccount as jest.Mock;
const mockLoad = loadNoticeContact as jest.Mock;
const mockSignIn = signInEmail as jest.Mock;
const mockSave = saveNoticeContact as jest.Mock;
const mockClear = clearNoticeContact as jest.Mock;

const saveButton = () => screen.getByRole('button', { name: 'Save and agree' });
const field = () => screen.getByLabelText('Email for legal notices');

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.uid = 'store-uid-1';
  mockGetAccount.mockResolvedValue(ACCOUNT);
  mockLoad.mockResolvedValue(null);
  mockSignIn.mockResolvedValue('sam@test.dev');
  mockSave.mockResolvedValue(SAVED);
  mockClear.mockResolvedValue(undefined);
});

describe('LegalNoticesScreen (GOO-914)', () => {
  it('starts with the sign-in address, shows the disclosure, and saves nothing until agreed', async () => {
    await render(<LegalNoticesScreen />);
    await waitFor(() => expect(field().props.value).toBe('sam@test.dev'));
    expect(screen.getByText('Where to send legal notices')).toBeTruthy();
    // Every line of the agreed text, each point with its bullet drawn rather than typed.
    for (const line of LEGAL_NOTICES_DISCLOSURE_LINES) {
      expect(screen.getByText(line.startsWith(LEGAL_NOTICES_BULLET) ? line.slice(LEGAL_NOTICES_BULLET.length) : line)).toBeTruthy();
    }
    expect(mockSignIn).toHaveBeenCalledWith(UID);
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull();
  });

  it('saves the edited address, normalized, pinned to the account', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    await render(<LegalNoticesScreen />);
    await waitFor(() => expect(field().props.value).toBe('sam@test.dev'));
    await fireEvent.changeText(field(), '  Sam@Test.dev ');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(screen.getByText('Legal notices go to sam@test.dev.')).toBeTruthy());
    expect(mockSave).toHaveBeenCalledWith('sam@test.dev', 1000, UID);
    expect(field().props.value).toBe('sam@test.dev');
    // Saved and unchanged: nothing more to agree to.
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    jest.restoreAllMocks();
  });

  it('holds Save while the address cannot be one', async () => {
    mockSignIn.mockResolvedValue(null);
    await render(<LegalNoticesScreen />);
    await waitFor(() => expect(field().props.value).toBe(''));
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field(), 'sam@test');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('shows the saved address and turns notices by email off', async () => {
    mockLoad.mockResolvedValue(SAVED);
    mockSignIn.mockResolvedValue('other@test.dev');
    await render(<LegalNoticesScreen />);
    expect(await screen.findByText('Legal notices go to sam@test.dev.')).toBeTruthy();
    expect(field().props.value).toBe('sam@test.dev');
    await fireEvent.press(screen.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(screen.queryByText('Legal notices go to sam@test.dev.')).toBeNull());
    expect(mockClear).toHaveBeenCalledWith(UID);
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull();
  });

  it('says so when a save fails, and keeps what was there', async () => {
    mockSave.mockRejectedValue(new Error('offline'));
    await render(<LegalNoticesScreen />);
    await waitFor(() => expect(field().props.value).toBe('sam@test.dev'));
    await fireEvent.press(saveButton());
    expect(await screen.findByText('Couldn’t save this setting. Please try again.')).toBeTruthy();
    expect(screen.queryByText('Legal notices go to sam@test.dev.')).toBeNull();
  });

  it('offers a retry when the address cannot be read', async () => {
    mockLoad.mockRejectedValueOnce(new Error('offline'));
    await render(<LegalNoticesScreen />);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByLabelText('Email for legal notices')).toBeNull();
    await fireEvent.press(retry);
    await waitFor(() => expect(field().props.value).toBe('sam@test.dev'));
  });

  it('shows no form without an account', async () => {
    mockGetAccount.mockResolvedValue({ signedIn: false, provider: null, name: null });
    await render(<LegalNoticesScreen />);
    await waitFor(() => expect(mockGetAccount).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByLabelText('Email for legal notices')).toBeNull();
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('clears the previous account\'s address when the session changes, and reads again', async () => {
    mockLoad.mockResolvedValueOnce(SAVED);
    const view = await render(<LegalNoticesScreen />);
    expect(await screen.findByText('Legal notices go to sam@test.dev.')).toBeTruthy();

    const OTHER = '44444444-4444-4444-8444-444444444444';
    mockGetAccount.mockResolvedValue({ ...ACCOUNT, uid: OTHER });
    mockLoad.mockResolvedValue(null);
    mockSignIn.mockResolvedValue('kit@test.dev');
    mockStore.uid = 'store-uid-2';
    await view.rerender(<LegalNoticesScreen />);

    await waitFor(() => expect(field().props.value).toBe('kit@test.dev'));
    expect(screen.queryByText('Legal notices go to sam@test.dev.')).toBeNull();
    expect(mockLoad).toHaveBeenLastCalledWith(OTHER);
  });

  it('drops a save answered after the session changed', async () => {
    let answer: (v: unknown) => void = () => {};
    mockSave.mockReturnValue(new Promise((r) => { answer = r; }));
    const view = await render(<LegalNoticesScreen />);
    await waitFor(() => expect(field().props.value).toBe('sam@test.dev'));
    await fireEvent.press(saveButton());

    mockGetAccount.mockResolvedValue({ ...ACCOUNT, uid: '44444444-4444-4444-8444-444444444444' });
    mockSignIn.mockResolvedValue('kit@test.dev');
    mockStore.uid = 'store-uid-2';
    await view.rerender(<LegalNoticesScreen />);
    await waitFor(() => expect(field().props.value).toBe('kit@test.dev'));

    await act(async () => { answer(SAVED); });
    expect(screen.queryByText('Legal notices go to sam@test.dev.')).toBeNull();
    expect(field().props.value).toBe('kit@test.dev');
  });

  it('drops a failure answered after the session changed', async () => {
    let fail: (e: unknown) => void = () => {};
    mockClear.mockReturnValue(new Promise((_r, j) => { fail = j; }));
    mockLoad.mockResolvedValueOnce(SAVED);
    const view = await render(<LegalNoticesScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Turn off' }));

    mockStore.uid = 'store-uid-2';
    await view.rerender(<LegalNoticesScreen />);
    await act(async () => { fail(new Error('late')); });
    expect(screen.queryByText('Couldn’t save this setting. Please try again.')).toBeNull();
  });
});
