import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { LOOK_BACK_LABEL, LOOK_BACK_NO_PERMISSION, LOOK_BACK_SAVE_FAILED, LookBackPushRow } from '../LookBackPushRow';
import { getAccount } from '../../../services/accountAuth';
import { loadPartMonthPush, setPartMonthPush } from '../../../supabase/journal';
import { ensureNotificationAccess, readNotificationAccess } from '../../../services/notificationPermission';
import { syncPushTokenToServer } from '../../../services/pushTokenSync';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/notificationPermission', () => ({
  ensureNotificationAccess: jest.fn(),
  readNotificationAccess: jest.fn(),
}));
jest.mock('../../../services/pushTokenSync', () => ({ syncPushTokenToServer: jest.fn() }));
jest.mock('../../../services/accountAuth', () => ({ getAccount: jest.fn() }));
jest.mock('../../../supabase/journal', () => ({
  loadPartMonthPush: jest.fn(),
  setPartMonthPush: jest.fn(),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = 'synthetic-uid-603';
const mockAccount = getAccount as jest.Mock;
const mockLoad = loadPartMonthPush as jest.Mock;
const mockSet = setPartMonthPush as jest.Mock;
const mockEnsure = ensureNotificationAccess as jest.Mock;
const mockAccess = readNotificationAccess as jest.Mock;
const mockSync = syncPushTokenToServer as jest.Mock;

const toggle = () => screen.getByRole('switch', { name: LOOK_BACK_LABEL });
const checked = () => toggle().props.accessibilityState.checked;

function held<T>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve: (v: T) => void = () => {};
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAccount.mockResolvedValue({ signedIn: false, provider: null, name: null, uid: UID, anonymous: true });
  mockLoad.mockResolvedValue(false);
  mockSet.mockImplementation(async (enabled: boolean) => enabled);
  mockAccess.mockResolvedValue('granted');
  mockEnsure.mockResolvedValue(true);
  mockSync.mockResolvedValue(undefined);
});

describe('LookBackPushRow (GOO-603)', () => {
  it('shows the stored value once read, held until then', async () => {
    const read = held<boolean>();
    mockLoad.mockReturnValueOnce(read.promise);
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeDisabled());
    await act(async () => read.resolve(true));
    expect(toggle()).toBeEnabled();
    expect(checked()).toBe(true);
    expect(mockLoad).toHaveBeenCalledWith(UID);
  });

  it('turns it on for the account it read', async () => {
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    expect(mockSet).toHaveBeenCalledWith(true, UID);
    expect(checked()).toBe(true);
    expect(screen.queryByText(LOOK_BACK_SAVE_FAILED)).toBeNull();
  });

  it('rolls back and says so when the save fails', async () => {
    mockSet.mockRejectedValueOnce(new Error('offline'));
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    expect(checked()).toBe(false);
    expect(screen.getByText(LOOK_BACK_SAVE_FAILED)).toBeTruthy();
  });

  it('runs saves one after another, so an older on cannot land after a newer off', async () => {
    const first = held<boolean>();
    mockSet.mockReturnValueOnce(first.promise).mockResolvedValueOnce(false);
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    await act(async () => fireEvent.press(toggle()));
    expect(mockSet).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve(true));
    expect(mockSet).toHaveBeenNthCalledWith(2, false, UID);
    expect(checked()).toBe(false);
  });

  it('a late failure of an older save neither rolls back nor reports', async () => {
    const first = held<boolean>();
    mockSet.mockReturnValueOnce(first.promise).mockResolvedValueOnce(false);
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    await act(async () => fireEvent.press(toggle()));
    await act(async () => first.reject(new Error('late')));
    expect(checked()).toBe(false);
    expect(screen.queryByText(LOOK_BACK_SAVE_FAILED)).toBeNull();
  });

  it('two failed saves restore the value the server last confirmed', async () => {
    mockLoad.mockResolvedValueOnce(true);
    mockSet.mockRejectedValue(new Error('offline'));
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    await act(async () => fireEvent.press(toggle()));
    expect(checked()).toBe(true);
    expect(screen.getByText(LOOK_BACK_SAVE_FAILED)).toBeTruthy();
  });

  it('turning it on asks for permission and registers this phone once granted', async () => {
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(LOOK_BACK_NO_PERMISSION)).toBeNull();
  });

  it('saves anyway and says so when this phone has notifications off', async () => {
    mockAccess.mockResolvedValue('blocked');
    mockEnsure.mockResolvedValue(false);
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    expect(mockSet).toHaveBeenCalledWith(true, UID);
    expect(mockSync).not.toHaveBeenCalled();
    expect(screen.getByText(LOOK_BACK_NO_PERMISSION)).toBeTruthy();
  });

  it('turning it off does not ask, and a failed permission step does not stop the save', async () => {
    mockEnsure.mockRejectedValueOnce(new Error('no module'));
    mockAccess.mockRejectedValueOnce(new Error('no module'));
    await render(<LookBackPushRow />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    await act(async () => fireEvent.press(toggle()));
    expect(checked()).toBe(true);
    await act(async () => fireEvent.press(toggle()));
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(checked()).toBe(false);
  });

  it('is hidden with no account to set it for', async () => {
    mockAccount.mockResolvedValueOnce({ signedIn: false, provider: null, name: null });
    await render(<LookBackPushRow />);
    await act(async () => {});
    expect(screen.queryByRole('switch')).toBeNull();
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('stays held when the stored value cannot be read', async () => {
    mockLoad.mockRejectedValueOnce(new Error('offline'));
    await render(<LookBackPushRow />);
    await act(async () => {});
    expect(toggle()).toBeDisabled();
  });

  it('does not touch state after it unmounts', async () => {
    const account = held<{ uid: string }>();
    // Every call, not once: a dev-mode effect may run twice, and both runs must find it unmounted.
    mockAccount.mockReturnValue(account.promise);
    const view = await render(<LookBackPushRow />);
    await view.unmount();
    await act(async () => account.resolve({ uid: UID }));
    expect(mockLoad).not.toHaveBeenCalled();

    mockAccount.mockResolvedValue({ uid: UID });
    const read = held<boolean>();
    mockLoad.mockReturnValue(read.promise);
    const second = await render(<LookBackPushRow />);
    await waitFor(() => expect(mockLoad).toHaveBeenCalled());
    await second.unmount();
    await act(async () => read.resolve(true));
  });
});
