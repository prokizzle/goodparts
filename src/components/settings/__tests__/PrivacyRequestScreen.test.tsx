/**
 * Wiring of app/settings/privacy-request.tsx (GOO-668 C3). The copy and the panel rules are
 * covered in src/services; these prove the screen calls the service for the uid it read, shows
 * the acknowledgement, keeps the history, and falls back to email where the server cannot help.
 */
import { AccessibilityInfo, Alert, Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import PrivacyRequestScreen from '../../../../app/settings/privacy-request';
import { getAccount, type Account } from '../../../services/accountAuth';
import { listPrivacyRequests, submitPrivacyRequest } from '../../../supabase/privacyRequests';
import type { PrivacyRequestSummary } from '../../../supabase/privacyRequestRpc';
import { PRIVACY_REQUEST_URL } from '../../../services/cloudDisclosure';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]), useRouter: () => ({ back: jest.fn() }) };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
const mockStore = { uid: '11111111-1111-4111-8111-111111111111' as string | null };
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (state: { uid: string | null }) => unknown) => selector(mockStore),
}));
jest.mock('../../../services/accountAuth', () => ({ getAccount: jest.fn() }));
jest.mock('../../../supabase/privacyRequests', () => ({
  listPrivacyRequests: jest.fn(),
  submitPrivacyRequest: jest.fn(),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = '11111111-1111-4111-8111-111111111111';
const ANONYMOUS: Account = { signedIn: false, provider: null, name: null, uid: UID, anonymous: true };
const NO_SESSION: Account = { signedIn: false, provider: null, name: null };
// What getAccount returns when neither getUser() nor getSession() can be read (ACCOUNT_IDENTITY_UNKNOWN).
const IDENTITY_UNKNOWN: Account = { signedIn: false, provider: null, name: null, identityUnknown: true };
const SIGNED_IN: Account = { signedIn: true, provider: 'apple', name: 'Sam', uid: UID };

const mockGetAccount = getAccount as jest.Mock;
const mockList = listPrivacyRequests as jest.Mock;
const mockSubmit = submitPrivacyRequest as jest.Mock;

const past = (overrides: Partial<PrivacyRequestSummary> = {}): PrivacyRequestSummary => ({
  ref: 'RR-PAST0-00001',
  kind: 'access',
  receivedAt: '2026-09-01T17:00:00Z',
  dueAt: '2026-10-16T17:00:00Z',
  extended: false,
  respondedAt: null,
  outcome: null,
  appealReceivedAt: null,
  appealDueAt: null,
  appealDecidedAt: null,
  appealOutcome: null,
  ...overrides,
});

const RECEIPT = {
  ref: 'RR-NEW00-00002',
  kind: 'delete',
  receivedAt: '2026-10-01T17:00:00Z',
  dueAt: '2026-11-15T17:00:00Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.uid = UID;
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  mockGetAccount.mockResolvedValue(ANONYMOUS);
  mockList.mockResolvedValue({ ok: true, value: [] });
  mockSubmit.mockResolvedValue({ ok: true, value: RECEIPT });
});

describe('PrivacyRequestScreen', () => {
  it('lists an anonymous journal\'s past requests, read for the session uid', async () => {
    mockList.mockResolvedValue({ ok: true, value: [past()] });
    await render(<PrivacyRequestScreen />);

    expect(await screen.findByText('YOUR REQUESTS')).toBeTruthy();
    expect(screen.getByText(/RR-PAST0-00001/)).toBeTruthy();
    expect(screen.getByText(/^In progress\. Due by/)).toBeTruthy();
    expect(mockList).toHaveBeenCalledWith(UID);
  });

  it('sends nothing until a kind is chosen', async () => {
    await render(<PrivacyRequestScreen />);
    const send = await screen.findByRole('button', { name: 'Send request' });

    await fireEvent.press(send);

    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('files the chosen kind for the uid it showed, then shows the reference and re-reads the list', async () => {
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Delete my data\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('Request received')).toBeTruthy();
    expect(screen.getByText('RR-NEW00-00002')).toBeTruthy();
    expect(screen.getByText(/^Delete my data, received .*We’ll respond by/)).toBeTruthy();
    expect(screen.getByText(/Keep this reference/)).toBeTruthy();
    expect(mockSubmit).toHaveBeenCalledWith('delete', UID);
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByRole('button', { name: 'Make another request' }));
    expect(screen.getByRole('radio', { name: /^Delete my data\./ }).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('explains the daily limit, offers email, and re-reads the list so the earlier requests show', async () => {
    mockSubmit.mockResolvedValue({ ok: false, failure: 'rate_limited' });
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^See what we hold\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('That’s five requests today')).toBeTruthy();
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByRole('link', { name: 'Email the privacy team' }));
    expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_REQUEST_URL);
  });

  it('does not re-read after a session change, and offers no email for it', async () => {
    mockSubmit.mockResolvedValue({ ok: false, failure: 'session_changed' });
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^See what we hold\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('Your account changed')).toBeTruthy();
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link', { name: 'Email the privacy team' })).toBeNull();
  });

  it('on a server without the RPCs, hides the form and offers email', async () => {
    mockList.mockResolvedValue({ ok: false, failure: 'unavailable' });
    await render(<PrivacyRequestScreen />);

    expect(await screen.findByText('Send it by email for now')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
  });

  it('shows the email address when the mail app cannot open', async () => {
    mockList.mockResolvedValue({ ok: false, failure: 'unavailable' });
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no mail app'));
    await render(<PrivacyRequestScreen />);

    await fireEvent.press(await screen.findByRole('link', { name: 'Email the privacy team' }));

    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Privacy request', expect.stringContaining('privacy@feelingmindful.com')));
  });

  it('with no server account on the device, never calls the service and offers email', async () => {
    mockGetAccount.mockResolvedValue(NO_SESSION);
    await render(<PrivacyRequestScreen />);

    expect(await screen.findByText('No journal account on this device yet')).toBeTruthy();
    expect(mockList).not.toHaveBeenCalled();
  });

  it('when no session can be read, says so rather than claiming there is no journal, and retries', async () => {
    mockGetAccount.mockResolvedValueOnce(IDENTITY_UNKNOWN);
    await render(<PrivacyRequestScreen />);

    expect(await screen.findByText('Couldn’t read your account')).toBeTruthy();
    expect(screen.queryByText('No journal account on this device yet')).toBeNull();
    expect(mockList).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'Send request' })).toBeTruthy();
    expect(mockList).toHaveBeenCalledWith(UID);
  });

  it('files one request when Send is pressed twice before the screen re-renders', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mockSubmit.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Delete my data\./ }));
    const send = screen.getByRole('button', { name: 'Send request' });

    await act(async () => {
      void fireEvent.press(send);
      void fireEvent.press(send);
    });
    expect(screen.getByRole('button', { name: 'Send request' }).props.accessibilityState).toMatchObject({ busy: true });
    await act(async () => { finish({ ok: true, value: RECEIPT }); });

    expect(await screen.findByText('Request received')).toBeTruthy();
    expect(mockSubmit).toHaveBeenCalledTimes(1);
  });

  it('drops a receipt that comes back after the account changed, and reloads for the new account', async () => {
    const OTHER = '22222222-2222-4222-8222-222222222222';
    let finish: (value: unknown) => void = () => undefined;
    mockSubmit.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Delete my data\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    mockGetAccount.mockResolvedValue({ ...ANONYMOUS, uid: OTHER });
    mockStore.uid = OTHER;
    await screen.rerender(<PrivacyRequestScreen />);
    await act(async () => { finish({ ok: true, value: RECEIPT }); });

    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(OTHER));
    expect(screen.queryByText('Request received')).toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('clears a shown receipt and the history when the account changes', async () => {
    const OTHER = '22222222-2222-4222-8222-222222222222';
    mockList.mockResolvedValueOnce({ ok: true, value: [past()] });
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Delete my data\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Request received')).toBeTruthy();

    mockGetAccount.mockResolvedValue({ ...ANONYMOUS, uid: OTHER });
    mockList.mockResolvedValue({ ok: true, value: [] });
    mockStore.uid = OTHER;
    await screen.rerender(<PrivacyRequestScreen />);

    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(OTHER));
    expect(screen.queryByText('Request received')).toBeNull();
    expect(screen.queryByText(/RR-PAST0-00001/)).toBeNull();
  });

  it('puts the acknowledgement in place of the form, announces it, and offers another request', async () => {
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Delete my data\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('Request received')).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Request received. Your reference is RR-NEW00-00002.');
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Make another request' }));

    expect(screen.getByRole('button', { name: 'Send request' })).toBeTruthy();
    expect(screen.queryByText('Request received')).toBeNull();
  });

  it('announces a failure after Send', async () => {
    mockSubmit.mockResolvedValue({ ok: false, failure: 'rate_limited' });
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^See what we hold\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    await waitFor(() => expect(AccessibilityInfo.announceForAccessibility)
      .toHaveBeenCalledWith(expect.stringMatching(/^That’s five requests today\. We take up to five/)));
  });

  it('groups the options for a screen reader and reads each one\'s detail as part of its name', async () => {
    await render(<PrivacyRequestScreen />);

    // The group is a container, not one focusable element, so it is found by its label.
    expect((await screen.findByLabelText('What would you like us to do?')).props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: /^Correct something\. .*After sending, email us/ })).toBeTruthy();
  });

  it('tells an anonymous journal before and after sending that a copy cannot be emailed', async () => {
    mockSubmit.mockResolvedValue({ ok: true, value: { ...RECEIPT, kind: 'export' } });
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Get a copy to take elsewhere\. .*can’t email/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText(/Export your data in Settings for what is on this device/)).toBeTruthy();
    expect(screen.getByText(/This journal has no email on it/)).toBeTruthy();
    expect(screen.queryByText(/email on your account/)).toBeNull();
  });

  it('tells a signed-in journal the reply goes to its email, and promises it the copy', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    mockSubmit.mockResolvedValue({ ok: true, value: { ...RECEIPT, kind: 'export' } });
    await render(<PrivacyRequestScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: /^Get a copy to take elsewhere\./ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText(/send it to you/)).toBeTruthy();
    expect(screen.getByText(/email on your account/)).toBeTruthy();
  });

  it('keeps the form up when only the history failed, and retries it', async () => {
    mockList.mockResolvedValueOnce({ ok: false, failure: 'failed' }).mockResolvedValueOnce({ ok: true, value: [past()] });
    await render(<PrivacyRequestScreen />);

    expect(await screen.findByText('We couldn’t load your earlier requests.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeTruthy();
    await fireEvent.press(screen.getByText('Retry'));

    expect(await screen.findByText(/RR-PAST0-00001/)).toBeTruthy();
    expect(mockList).toHaveBeenLastCalledWith(UID);
  });
});
