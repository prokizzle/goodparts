import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { LegalNoticesRow } from '../LegalNoticesRow';
import { loadNoticeContact } from '../../../supabase/journal';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../supabase/journal', () => ({ loadNoticeContact: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const mockLoad = loadNoticeContact as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('LegalNoticesRow (GOO-914)', () => {
  it('shows the saved address, read for the account, and opens the screen', async () => {
    mockLoad.mockResolvedValue({ email: 'sam@test.dev', version: '2026-10-30', setAt: 'x' });
    await render(<LegalNoticesRow uid="u1" />);
    expect(await screen.findByText('sam@test.dev')).toBeTruthy();
    expect(mockLoad).toHaveBeenCalledWith('u1');
    await fireEvent.press(screen.getByRole('button', { name: /Legal notices/ }));
    expect(mockPush).toHaveBeenCalledWith('/settings/legal-notices');
  });

  it('says Not set when there is none', async () => {
    mockLoad.mockResolvedValue(null);
    await render(<LegalNoticesRow uid="u1" />);
    expect(await screen.findByText('Not set')).toBeTruthy();
  });

  it('shows no subtitle when the read fails', async () => {
    mockLoad.mockRejectedValue(new Error('offline'));
    await render(<LegalNoticesRow uid="u1" />);
    await waitFor(() => expect(mockLoad).toHaveBeenCalled());
    expect(screen.queryByText('Not set')).toBeNull();
    expect(screen.getByText('Legal notices')).toBeTruthy();
  });

  it('drops an answer that lands after it left the screen', async () => {
    let resolve: (v: unknown) => void = () => {};
    mockLoad.mockReturnValue(new Promise((r) => { resolve = r; }));
    const view = await render(<LegalNoticesRow uid="u1" />);
    await view.unmount();
    resolve(null);
    let reject: (e: unknown) => void = () => {};
    mockLoad.mockReturnValue(new Promise((_r, j) => { reject = j; }));
    const again = await render(<LegalNoticesRow uid="u1" />);
    await again.unmount();
    reject(new Error('late'));
    await Promise.resolve();
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });
});
