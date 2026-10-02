import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ChatGptConnectionCard } from '../ChatGptConnectionCard';
import { disconnectChatGpt, loadChatGptGrants } from '../../../services/chatgptConnection';
import { accountChangedError } from '../../../services/chatgptConnectionState';
import { Colors } from '../../../design-tokens/colors';

// A focus the test can fire again, as expo-router does when the screen comes back into view.
let mockRefocus: () => void = () => undefined;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (effect: () => void) => {
      mockRefocus = effect;
      useEffect(effect, [effect]);
    },
  };
});
jest.mock('../../../services/chatgptConnection', () => ({
  loadChatGptGrants: jest.fn(),
  disconnectChatGpt: jest.fn(),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = '22222222-2222-4222-8222-222222222222';
const GRANT = { clientId: 'c1', clientName: 'ChatGPT', grantedAt: '2026-10-01T10:00:00Z' };
const mockLoad = loadChatGptGrants as jest.Mock;
const mockDisconnect = disconnectChatGpt as jest.Mock;

function lastAlertButtons(): AlertButton[] {
  return (jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
}

/** Nothing on screen names ChatGPT: the connector is off, so the card must not advertise it. */
function expectNothingRendered() {
  expect(screen.queryByText(/ChatGPT/)).toBeNull();
  expect(screen.queryByLabelText(/ChatGPT/)).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.toJSON()).toBeNull();
}

async function confirmDisconnect() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect ChatGPT' }));
  await act(async () => lastAlertButtons()[1].onPress?.());
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockLoad.mockResolvedValue([GRANT]);
  mockDisconnect.mockResolvedValue('disconnected');
});

describe('ChatGptConnectionCard: hidden unless the account holds a grant', () => {
  it('renders nothing while it checks, then the connection and its date', async () => {
    let resolve: (grants: unknown[]) => void = () => undefined;
    mockLoad.mockReturnValue(new Promise((r) => (resolve = r)));
    await render(<ChatGptConnectionCard uid={UID} />);
    expectNothingRendered();

    await act(async () => resolve([GRANT]));
    expect(screen.getByText('ChatGPT')).toBeTruthy();
    expect(screen.getByText(/Connected since October 1, 2026/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Disconnect ChatGPT' })).toBeTruthy();
    expect(mockLoad).toHaveBeenCalledWith(UID);
  });

  it('renders nothing for an account with no grant', async () => {
    mockLoad.mockResolvedValue([]);
    await render(<ChatGptConnectionCard uid={UID} />);
    await waitFor(() => expect(mockLoad).toHaveBeenCalledWith(UID));
    await act(async () => undefined);
    expectNothingRendered();
  });

  it.each([
    ['the list fails', new Error('offline')],
    ['the session is another account now', accountChangedError()],
  ])('renders nothing when %s', async (_label, error) => {
    mockLoad.mockRejectedValue(error);
    await render(<ChatGptConnectionCard uid={UID} />);
    await waitFor(() => expect(mockLoad).toHaveBeenCalled());
    await act(async () => undefined);
    expectNothingRendered();
  });

  it('outlines Disconnect in the colour of its label, so the boundary is visible', async () => {
    await render(<ChatGptConnectionCard uid={UID} />);
    expect(await screen.findByRole('button', { name: 'Disconnect ChatGPT' })).toHaveStyle({ borderColor: Colors.errorText });
  });
});

describe('ChatGptConnectionCard: disconnect', () => {
  it('asks before disconnecting, and Cancel changes nothing', async () => {
    await render(<ChatGptConnectionCard uid={UID} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect ChatGPT' }));

    const [title, body] = jest.mocked(Alert.alert).mock.calls.at(-1) ?? [];
    expect(title).toBe('Disconnect ChatGPT?');
    expect(body).toMatch(/stays with OpenAI/);
    expect(lastAlertButtons().map((b) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Disconnect', 'destructive'],
    ]);
    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('keeps the card for the success message in the same visit, then hides it on the next focus', async () => {
    await render(<ChatGptConnectionCard uid={UID} />);
    mockLoad.mockResolvedValue([]);
    await confirmDisconnect();

    expect(mockDisconnect).toHaveBeenCalledWith(UID);
    const message = await screen.findByText('ChatGPT is disconnected.');
    expect(message.props.accessibilityLiveRegion).toBe('polite');
    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Disconnect ChatGPT' })).toBeNull();
    expect(screen.queryByText(/Connected since/)).toBeNull();

    await act(async () => mockRefocus());
    expectNothingRendered();
  });

  it('keeps the success message even if the re-read fails', async () => {
    await render(<ChatGptConnectionCard uid={UID} />);
    mockLoad.mockRejectedValue(new Error('offline'));
    await confirmDisconnect();

    expect(await screen.findByText('ChatGPT is disconnected.')).toBeTruthy();
  });

  it('keeps the card and its Disconnect when some grants remain', async () => {
    mockDisconnect.mockResolvedValue('partial');
    await render(<ChatGptConnectionCard uid={UID} />);
    await confirmDisconnect();

    expect(
      await screen.findByText('Couldn’t disconnect every ChatGPT connection. Some connections were disconnected; try again to finish.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Disconnect ChatGPT' })).toBeTruthy();

    await act(async () => mockRefocus());
    expect(await screen.findByRole('button', { name: 'Disconnect ChatGPT' })).toBeTruthy();
    expect(screen.queryByText(/Couldn’t disconnect every/)).toBeNull();
  });

  it('locks the button while the disconnect runs', async () => {
    let finish: (outcome: string) => void = () => undefined;
    mockDisconnect.mockReturnValue(new Promise((r) => (finish = r)));
    await render(<ChatGptConnectionCard uid={UID} />);
    await confirmDisconnect();

    const button = screen.getByRole('button', { name: 'Disconnect ChatGPT' });
    expect(button).toBeDisabled();
    expect(button).toBeBusy();
    expect(screen.getByLabelText('Disconnecting ChatGPT')).toBeTruthy();

    await act(async () => finish('failed'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Disconnect ChatGPT' })).toBeEnabled());
    expect(screen.queryByLabelText('Disconnecting ChatGPT')).toBeNull();
  });

  it.each([
    ['failed', 'Couldn’t disconnect ChatGPT. Nothing changed. Check your connection and try again.', Colors.errorText],
    ['disconnected_unrecorded', 'ChatGPT is disconnected. We couldn’t save a record of it yet and will try again.', Colors.textSecondary],
    ['account_changed', 'You’re signed in to a different account now. Nothing was disconnected.', Colors.errorText],
  ])('says what happened when the disconnect ends %s', async (outcome, message, color) => {
    mockDisconnect.mockResolvedValue(outcome);
    await render(<ChatGptConnectionCard uid={UID} />);
    await confirmDisconnect();

    expect(await screen.findByText(message)).toHaveStyle({ color });
  });
});

describe('ChatGptConnectionCard: stale loads', () => {
  const OTHER = '33333333-3333-4333-8333-333333333333';

  it('ignores a load that a newer one replaced', async () => {
    let first: (grants: unknown[]) => void = () => undefined;
    mockLoad.mockReturnValueOnce(new Promise((r) => (first = r))).mockRejectedValueOnce(new Error('offline'));
    const view = await render(<ChatGptConnectionCard uid={UID} />);
    await view.rerender(<ChatGptConnectionCard uid={OTHER} />);
    await waitFor(() => expect(mockLoad).toHaveBeenCalledWith(OTHER));

    await act(async () => first([GRANT]));
    expectNothingRendered();
  });

  it('drops a disconnect that finishes after the account changed, and keeps the new account hidden', async () => {
    let finish: (outcome: string) => void = () => undefined;
    mockDisconnect.mockReturnValue(new Promise((r) => (finish = r)));
    const view = await render(<ChatGptConnectionCard uid={UID} />);
    await confirmDisconnect();

    mockLoad.mockResolvedValue([]);
    await view.rerender(<ChatGptConnectionCard uid={OTHER} />);
    await waitFor(() => expect(mockLoad).toHaveBeenCalledWith(OTHER));
    const loadsBefore = mockLoad.mock.calls.length;

    await act(async () => finish('disconnected'));
    expectNothingRendered();
    expect(mockLoad).toHaveBeenCalledTimes(loadsBefore);
  });

  it('ignores a failure from a load that a newer one replaced', async () => {
    let fail: (error: Error) => void = () => undefined;
    mockLoad.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValueOnce([GRANT]);
    const view = await render(<ChatGptConnectionCard uid={UID} />);
    await view.rerender(<ChatGptConnectionCard uid={OTHER} />);
    expect(await screen.findByText(/Connected since/)).toBeTruthy();

    await act(async () => fail(new Error('offline')));
    expect(screen.getByText(/Connected since/)).toBeTruthy();
  });
});
