import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import PrivacyScreen from '../../../../app/settings/privacy';
import { getAccount, type Account } from '../../../services/accountAuth';
import { forgetCloudConsent } from '../../../services/transcriptionPreference';
import {
  activeProcessingWithdrawals,
  reinstateAccountProcessing,
  withdrawAccountProcessing,
} from '../../../supabase/journal';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush, back: jest.fn() }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/accountAuth', () => ({ getAccount: jest.fn() }));
jest.mock('../../../services/transcriptionPreference', () => ({ forgetCloudConsent: jest.fn() }));
const mockNoteAnalyticsWithdrawn = jest.fn();
jest.mock('../../../services/analyticsConsent', () => ({
  noteAnalyticsProcessingWithdrawn: (uid: string) => mockNoteAnalyticsWithdrawn(uid),
}));
const mockSyncConsentLedger = jest.fn(async (_uid: string) => {});
jest.mock('../../../services/consentLedger', () => ({
  syncConsentLedger: (uid: string) => mockSyncConsentLedger(uid),
}));
const mockAnalyticsRow = jest.fn((_props: { uid: string; paused: boolean | null }) => null);
const mockAnalyticsRowMounted = jest.fn();
jest.mock('../AnalyticsConsentRow', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    AnalyticsConsentRow: (props: { uid: string; paused: boolean | null }) => {
      useEffect(() => mockAnalyticsRowMounted(), []);
      return mockAnalyticsRow(props);
    },
  };
});
interface CollectionRowProps {
  uid: string;
  withdrawn: boolean | null;
  busy?: boolean;
  onTurnOff: () => void;
  onTurnedOn: () => void;
}
const mockCollectionRow = jest.fn((_props: CollectionRowProps) => null);
jest.mock('../CollectionConsentRow', () => ({
  CollectionConsentRow: (props: CollectionRowProps) => mockCollectionRow(props),
}));
const collectionRow = () => mockCollectionRow.mock.lastCall?.[0] as CollectionRowProps;
const mockLoadChatGpt = jest.fn(async (_uid: string) => [] as unknown[]);
jest.mock('../../../services/chatgptConnection', () => ({
  loadChatGptGrants: (uid: string) => mockLoadChatGpt(uid),
  disconnectChatGpt: jest.fn(),
}));
const mockLegalNoticesRow = jest.fn((_props: { uid: string }) => null);
jest.mock('../LegalNoticesRow', () => ({
  LegalNoticesRow: (props: { uid: string }) => mockLegalNoticesRow(props),
}));
jest.mock('../../../supabase/journal', () => ({
  activeProcessingWithdrawals: jest.fn(),
  withdrawAccountProcessing: jest.fn(),
  reinstateAccountProcessing: jest.fn(),
}));
jest.mock('../../../store/journalStore', () => {
  const state = { uid: 'journal-store-uid' };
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

const ANON_UID = '11111111-1111-4111-8111-111111111111';
const SIGNED_IN_UID = '22222222-2222-4222-8222-222222222222';
const ANONYMOUS: Account = { signedIn: false, provider: null, name: null, uid: ANON_UID, anonymous: true };
const SIGNED_IN: Account = { signedIn: true, provider: 'apple', name: 'Nick', uid: SIGNED_IN_UID };
const NO_SESSION: Account = { signedIn: false, provider: null, name: null };

const mockGetAccount = getAccount as jest.Mock;
const mockActive = activeProcessingWithdrawals as jest.Mock;
const mockWithdraw = withdrawAccountProcessing as jest.Mock;
const mockReinstate = reinstateAccountProcessing as jest.Mock;
const mockForget = forgetCloudConsent as jest.Mock;

function confirmLastAlert() {
  const buttons = (jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
  const confirm = buttons.find((button) => button.style !== 'cancel');
  confirm?.onPress?.();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockActive.mockResolvedValue([]);
  mockWithdraw.mockResolvedValue('2026-10-01T00:00:00Z');
  mockReinstate.mockResolvedValue(undefined);
  mockForget.mockResolvedValue(true);
});

describe('PrivacyScreen account-wide controls', () => {
  it('shows withdrawal controls to an anonymous session, read for that session uid', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    await render(<PrivacyScreen />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw optional sharing' })).toBeTruthy());
    // GOO-918: collection is the consent toggle, which withdraws when turned off; no second control.
    expect(screen.queryByRole('button', { name: 'Withdraw future collection' })).toBeNull();
    expect(collectionRow()).toMatchObject({ uid: ANON_UID, withdrawn: false, busy: false });
    expect(screen.queryByText('Sign in to manage account controls')).toBeNull();
    expect(mockActive).toHaveBeenCalledWith(ANON_UID);
    // GOO-914: where legal notices go, for the same account.
    expect(mockLegalNoticesRow).toHaveBeenLastCalledWith({ uid: ANON_UID });
  });

  it('names the controls as GoodParts’ own, since withdrawals are per app (GOO-836)', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);

    expect(await screen.findByText('GoodParts controls')).toBeTruthy();
    expect(screen.queryByText('Account-wide controls')).toBeNull();
    expect(screen.getByText(/do not change our other apps/)).toBeTruthy();
  });

  it('withdraws for an anonymous session pinned to the uid the user confirmed', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(collectionRow()?.withdrawn).toBe(false));
    await act(async () => collectionRow().onTurnOff());
    expect(jest.mocked(Alert.alert).mock.calls.at(-1)?.[0]).toBe('Withdraw future collection?');

    confirmLastAlert();

    await waitFor(() => expect(mockWithdraw).toHaveBeenCalledWith('collection', ANON_UID));
    await waitFor(() => expect(mockActive).toHaveBeenCalledTimes(2));
    // GOO-893: the device grant follows the server's revoke, for the account that withdrew.
    expect(mockForget).toHaveBeenCalledWith(ANON_UID);
  });

  it('keeps the cloud grant when only optional sharing is withdrawn', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Withdraw optional sharing' }));

    confirmLastAlert();

    await waitFor(() => expect(mockWithdraw).toHaveBeenCalledWith('optional_sharing', SIGNED_IN_UID));
    await waitFor(() => expect(mockActive).toHaveBeenCalledTimes(2));
    expect(mockForget).not.toHaveBeenCalled();
  });

  it.each(['collection', 'optional_sharing'])('closes the analytics gate at once on a %s withdrawal, then re-reads the ledger (GOO-776)', async (scope) => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);
    if (scope === 'collection') {
      await waitFor(() => expect(collectionRow()?.withdrawn).toBe(false));
      await act(async () => collectionRow().onTurnOff());
    } else {
      await fireEvent.press(await screen.findByRole('button', { name: 'Withdraw optional sharing' }));
    }

    confirmLastAlert();

    await waitFor(() => expect(mockSyncConsentLedger).toHaveBeenCalledWith(SIGNED_IN_UID));
    expect(mockWithdraw).toHaveBeenCalledWith(scope, SIGNED_IN_UID);
    expect(mockNoteAnalyticsWithdrawn).toHaveBeenCalledWith(SIGNED_IN_UID);
    expect(mockWithdraw.mock.invocationCallOrder[0]).toBeLessThan(mockNoteAnalyticsWithdrawn.mock.invocationCallOrder[0]);
  });

  it('restores an active withdrawal for a signed-in account pinned to its uid', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    mockActive.mockResolvedValue([
      { scope: 'optional_sharing', requestedAt: 'x', requestedBy: 'user', effectiveAt: 'x', reinstatedAt: null },
    ]);
    await render(<PrivacyScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Restore optional sharing' }));

    confirmLastAlert();

    await waitFor(() => expect(mockReinstate).toHaveBeenCalledWith('optional_sharing', SIGNED_IN_UID));
    // A reinstatement leaves the gate to the ledger's own answer.
    await waitFor(() => expect(mockSyncConsentLedger).toHaveBeenCalledWith(SIGNED_IN_UID));
    expect(mockNoteAnalyticsWithdrawn).not.toHaveBeenCalled();
  });

  it('asks a session with no uid to sign in and never reads withdrawals', async () => {
    mockGetAccount.mockResolvedValue(NO_SESSION);
    await render(<PrivacyScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Sign in to manage account controls' }));

    expect(mockPush).toHaveBeenCalledWith('/settings/sign-in');
    expect(mockActive).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Withdraw optional sharing' })).toBeNull();
    expect(mockCollectionRow).not.toHaveBeenCalled();
    expect(mockLegalNoticesRow).not.toHaveBeenCalled();
  });

  it('shows the inline error and no controls when withdrawals cannot be read', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    mockActive.mockRejectedValue(new Error('offline'));
    await render(<PrivacyScreen />);

    expect(await screen.findByText(/couldn’t load your account controls/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Withdraw optional sharing' })).toBeNull();
    // The collection toggle stays, with the withdrawals unknown: it can be turned off, not on.
    expect(collectionRow()).toMatchObject({ uid: ANON_UID, withdrawn: null });
  });

  it('reports a failed withdrawal without claiming success', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    mockWithdraw.mockRejectedValue(new Error('expected_caller_mismatch'));
    await render(<PrivacyScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Withdraw optional sharing' }));

    confirmLastAlert();

    expect(await screen.findByText(/Couldn’t withdraw optional sharing/)).toBeTruthy();
    expect(mockNoteAnalyticsWithdrawn).not.toHaveBeenCalled();
  });

  it('links to the in-app privacy request beside the email route (GOO-668 C3)', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    await render(<PrivacyScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Make a privacy request in the app' }));

    expect(mockPush).toHaveBeenCalledWith('/settings/privacy-request');
    expect(screen.getByRole('link', { name: 'Email a privacy request instead' })).toBeTruthy();
  });
});

describe('PrivacyScreen collection toggle (GOO-918)', () => {
  it('tells the toggle when a collection withdrawal is in force, ignoring a reinstated one', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    mockActive.mockResolvedValue([
      { scope: 'collection', requestedAt: 'x', requestedBy: SIGNED_IN_UID, effectiveAt: 'x', reinstatedAt: null },
    ]);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(collectionRow()).toMatchObject({ uid: SIGNED_IN_UID, withdrawn: true }));

    mockActive.mockResolvedValue([
      { scope: 'optional_sharing', requestedAt: 'x', requestedBy: SIGNED_IN_UID, effectiveAt: 'x', reinstatedAt: null },
    ]);
    mockCollectionRow.mockClear();
    await render(<PrivacyScreen />);
    await waitFor(() => expect(collectionRow()).toMatchObject({ uid: SIGNED_IN_UID, withdrawn: false }));
  });

  it('re-reads the withdrawals and syncs the ledger once the toggle has turned collection on', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(collectionRow()?.withdrawn).toBe(false));

    await act(async () => collectionRow().onTurnedOn());

    await waitFor(() => expect(mockActive).toHaveBeenCalledTimes(2));
    expect(mockSyncConsentLedger).toHaveBeenCalledWith(SIGNED_IN_UID);
    expect(mockWithdraw).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('cancelling the withdrawal changes nothing', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(collectionRow()?.withdrawn).toBe(false));
    await act(async () => collectionRow().onTurnOff());
    expect(mockWithdraw).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
  });

  it('holds the toggle while a withdrawal is being changed', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    let finish: (at: string) => void = () => {};
    mockWithdraw.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await render(<PrivacyScreen />);
    await waitFor(() => expect(collectionRow()?.withdrawn).toBe(false));
    await act(async () => collectionRow().onTurnOff());
    await act(async () => confirmLastAlert());
    await waitFor(() => expect(collectionRow().busy).toBe(true));
    await act(async () => finish('2026-10-01T00:00:00Z'));
    await waitFor(() => expect(collectionRow().busy).toBe(false));
  });
});

describe('PrivacyScreen analytics toggle (GOO-969)', () => {
  it('shows the toggle for the account the screen read, anonymous or not', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: ANON_UID, paused: false }));
  });

  it('holds it off while any withdrawal is in force, but not a reinstated one', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    mockActive.mockResolvedValue([
      { scope: 'optional_sharing', requestedAt: 'x', requestedBy: SIGNED_IN_UID, effectiveAt: null, reinstatedAt: null },
    ]);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: SIGNED_IN_UID, paused: true }));

    mockActive.mockResolvedValue([
      { scope: 'collection', requestedAt: 'x', requestedBy: SIGNED_IN_UID, effectiveAt: null, reinstatedAt: 'y' },
    ]);
    mockAnalyticsRow.mockClear();
    await render(<PrivacyScreen />);
    await waitFor(() => expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: SIGNED_IN_UID, paused: false }));
  });

  it('is not shown without a session', async () => {
    mockGetAccount.mockResolvedValue(NO_SESSION);
    await render(<PrivacyScreen />);
    expect(await screen.findByText('Sign in to manage account controls')).toBeTruthy();
    expect(mockAnalyticsRow).not.toHaveBeenCalled();
  });

  it('stays, with the withdrawals unknown, when they could not be read: turning off needs no network', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    mockActive.mockRejectedValue(new Error('offline'));
    await render(<PrivacyScreen />);
    await waitFor(() => expect(screen.getByText(/couldn’t load your account controls/)).toBeTruthy());
    expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: SIGNED_IN_UID, paused: null });
  });

  it('stays, with the withdrawals unknown, while they load, and is not remounted by a refresh', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    let finish: (rows: unknown[]) => void = () => {};
    mockActive.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await render(<PrivacyScreen />);
    await waitFor(() => expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: SIGNED_IN_UID, paused: null }));

    await act(async () => finish([]));
    await waitFor(() => expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: SIGNED_IN_UID, paused: false }));

    await fireEvent.press(screen.getByRole('button', { name: 'Withdraw optional sharing' }));
    await act(async () => confirmLastAlert());
    await waitFor(() => expect(mockActive).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockAnalyticsRow).toHaveBeenLastCalledWith({ uid: SIGNED_IN_UID, paused: false }));
    expect(mockAnalyticsRowMounted).toHaveBeenCalledTimes(1);
  });
});

describe('PrivacyScreen ChatGPT connection (GOO-901)', () => {
  const GRANT = { clientId: 'c1', clientName: 'ChatGPT', grantedAt: '2026-10-01T10:00:00Z' };

  it('shows the ChatGPT card only to an account holding a grant, read for that account', async () => {
    mockLoadChatGpt.mockResolvedValueOnce([GRANT]);
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);

    expect(await screen.findByText(/^Connected since/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Disconnect ChatGPT' })).toBeTruthy();
    expect(mockLoadChatGpt).toHaveBeenCalledWith(SIGNED_IN_UID);
  });

  it('shows nothing about ChatGPT to a signed-in account with no grant', async () => {
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);
    await waitFor(() => expect(mockLoadChatGpt).toHaveBeenCalledWith(SIGNED_IN_UID));
    await act(async () => undefined);

    // No card, and since GOO-936 no other line names ChatGPT either.
    expect(screen.queryByText(/ChatGPT/)).toBeNull();
    expect(screen.queryByText(/Connected since|Not connected|ChatGPT connection/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disconnect ChatGPT' })).toBeNull();
  });

  it('reads the grants of any account that is not anonymous, an email sign-in included', async () => {
    // deriveAccount sets signedIn only for Google and Apple, but the web consent page also signs
    // in by email, and that account can hold a ChatGPT grant too.
    const EMAIL: Account = { signedIn: false, provider: null, name: null, uid: SIGNED_IN_UID };
    mockLoadChatGpt.mockResolvedValueOnce([GRANT]);
    mockGetAccount.mockResolvedValue(EMAIL);
    await render(<PrivacyScreen />);

    expect(await screen.findByText(/^Connected since/)).toBeTruthy();
    expect(mockLoadChatGpt).toHaveBeenCalledWith(SIGNED_IN_UID);
  });

  it('never reads grants for an anonymous journal, or with no session', async () => {
    mockGetAccount.mockResolvedValue(ANONYMOUS);
    await render(<PrivacyScreen />);
    await screen.findByRole('button', { name: 'Withdraw optional sharing' });
    expect(screen.queryByText('ChatGPT')).toBeNull();

    mockGetAccount.mockResolvedValue(NO_SESSION);
    await render(<PrivacyScreen />);
    await screen.findByText('Sign in to manage account controls');
    expect(screen.queryByText('ChatGPT')).toBeNull();
    expect(mockLoadChatGpt).not.toHaveBeenCalled();
  });

  it('keeps ChatGPT out of the rights copy while the connector is off', async () => {
    // GOO-936: an instruction to use a feature nobody can reach is an App Review risk. A
    // connected account still gets the ChatGPT card, which renders only when a grant exists.
    mockGetAccount.mockResolvedValue(SIGNED_IN);
    await render(<PrivacyScreen />);

    const rights = await screen.findByText(/Until withdrawal is confirmed, stop submitting entries\./);
    expect(rights.props.children).not.toMatch(/ChatGPT/);
    expect(screen.queryByText(/ChatGPT control on this screen/)).toBeNull();
  });
});
