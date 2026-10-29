import React, { useContext } from 'react';
import { AccessibilityInfo, AppState, Linking, Modal, StyleSheet, Text, Dimensions, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { SecurityNoticeFrame } from '../SecurityNoticeFrame';
import { ModalSafeArea, useWindowInsets } from '../ModalSafeArea';
import { securityNoticeTextMaxHeight } from '../../../services/securityNoticeLayout';
import { acknowledgeSecurityNotice, fetchCurrentSecurityNotice } from '../../../supabase/securityNotices';
import type { SecurityNotice } from '../../../supabase/securityNoticeRpc';

// GOO-913: the banner, driven through the real hook and reducer with the two server calls faked.

const mockEnv = { online: true, blocked: false };

jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  return { ...actual, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) };
});
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
// jest-expo 58 mocks the notifications emitter's addListener as a bare jest.fn(), so the real
// listeners return no subscription and the hook's cleanup threw. This frame test never
// delivers a push; it needs only a subscription to remove.
jest.mock('expo-notifications', () => ({
  ...jest.requireActual('expo-notifications'),
  addNotificationReceivedListener: () => ({ remove: jest.fn() }),
  addNotificationResponseReceivedListener: () => ({ remove: jest.fn() }),
}));
jest.mock('../../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({ uid: 'u1' })) };
});
jest.mock('../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => mockEnv.online }));
jest.mock('../../../supabase/config', () => ({}));
jest.mock('../../recording/RecordingProvider', () => ({ useRecording: () => ({ handoffBlocked: mockEnv.blocked }) }));
jest.mock('../../../services/securityNoticeCache', () => ({
  readStoredSecurityNotice: jest.fn(() => Promise.resolve(null)),
  saveStoredSecurityNotice: jest.fn(() => Promise.resolve()),
  clearStoredSecurityNotice: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../supabase/securityNotices', () => ({
  fetchCurrentSecurityNotice: jest.fn(),
  acknowledgeSecurityNotice: jest.fn(),
}));

const fetchNotice = fetchCurrentSecurityNotice as jest.Mock;
const ack = acknowledgeSecurityNotice as jest.Mock;

const NOTICE: SecurityNotice = {
  id: 7,
  title: 'Important: a security problem affected your account',
  body: 'On 1 October we learned that a vendor exposed account ids.\n\nWhat we did: we closed the access.',
  severity: 'urgent',
  url: null,
  ackedAt: null,
};

const FAILED_COPY = /We couldn’t record that you’ve read this/;

let appStateListener: ((state: AppStateStatus) => void) | null = null;

function WindowInsetProbe() {
  return <Text testID="window-probe">{`top:${useWindowInsets().top}`}</Text>;
}

function InsetProbe({ testID = 'probe' }: { testID?: string }) {
  const insets = useContext(SafeAreaInsetsContext);
  return <Text testID={testID}>{`top:${insets?.top}`}</Text>;
}

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
};

const frame = (extra: React.ReactNode = null) => (
  <SafeAreaInsetsContext.Provider value={{ top: 47, bottom: 34, left: 0, right: 0 }}>
    <SecurityNoticeFrame>
      <InsetProbe />
      {extra}
    </SecurityNoticeFrame>
  </SafeAreaInsetsContext.Provider>
);

async function renderFrame(extra: React.ReactNode = null) {
  const view = await render(frame(extra));
  await flush();
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEnv.online = true;
  mockEnv.blocked = false;
  fetchNotice.mockResolvedValue({ ok: true, value: NOTICE });
  ack.mockResolvedValue({ ok: true, value: '2026-10-02T13:00:00Z' });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() } as ReturnType<typeof AppState.addEventListener>;
  });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

it('shows the title as a heading and the body as plain text, above the screens', async () => {
  await renderFrame();
  expect(screen.getByRole('header', { name: NOTICE.title })).toBeTruthy();
  expect(screen.getByText(NOTICE.body)).toBeTruthy();
  expect(screen.getByTestId('probe')).toHaveTextContent('top:0');
});

it('moves accessibility focus to its title once, without a second, separate announcement', async () => {
  const view = await renderFrame();
  expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
  expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(expect.anything(), 'focus');
  expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  await view.rerender(frame());
  await flush();
  expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
});

it('holds the focus move while a take or a recording modal holds the screen, then makes it', async () => {
  mockEnv.blocked = true;
  const view = await renderFrame();
  expect(screen.getByTestId('security-notice-banner')).toBeTruthy();
  expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();
  mockEnv.blocked = false;
  await view.rerender(frame());
  await flush();
  expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
});

it('labels the banner as a security notice, above the operator’s title', async () => {
  await renderFrame();
  expect(screen.getByText('Security notice')).toBeTruthy();
});

it('keeps the acknowledgement outside the scrolling text, capped, so large text never pushes it off screen', async () => {
  await renderFrame();
  const text = screen.getByTestId('security-notice-text');
  const { height } = Dimensions.get('window');
  expect(StyleSheet.flatten(text.props.style).maxHeight).toBe(securityNoticeTextMaxHeight({ windowHeight: height, topInset: 47 }));
  expect(within(text).getByRole('header', { name: NOTICE.title })).toBeTruthy();
  expect(within(text).queryByRole('button')).toBeNull();
  const actions = screen.getByTestId('security-notice-actions');
  expect(within(actions).getByText('I’ve read this').props.maxFontSizeMultiplier).toBe(2);
});

it('gives a Modal opened under the banner the window’s real top inset back', async () => {
  await renderFrame(
    <Modal visible>
      <ModalSafeArea>
        <InsetProbe testID="modal-probe" />
      </ModalSafeArea>
    </Modal>,
  );
  expect(screen.getByTestId('probe')).toHaveTextContent('top:0');
  expect(screen.getByTestId('modal-probe')).toHaveTextContent('top:47');
});

it('has no way to dismiss it but the acknowledgement: no close button, no link without a URL', async () => {
  await renderFrame();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'I’ve read this' })).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});

it('hides once the acknowledgement is recorded, and gives the screens their inset back', async () => {
  await renderFrame();
  await act(async () => fireEvent.press(screen.getByRole('button', { name: 'I’ve read this' })));
  await flush();
  expect(ack).toHaveBeenCalledWith(7, 'u1');
  expect(screen.queryByTestId('security-notice-banner')).toBeNull();
  expect(screen.getByTestId('probe')).toHaveTextContent('top:47');
});

it('stays up with the failure explained when offline, and the reconnect retry hides it', async () => {
  const view = await renderFrame();
  mockEnv.online = false;
  await view.rerender(frame());
  await act(async () => fireEvent.press(screen.getByRole('button', { name: 'I’ve read this' })));
  expect(screen.getByTestId('security-notice-banner')).toBeTruthy();
  expect(screen.getByText(FAILED_COPY)).toBeTruthy();
  expect(ack).not.toHaveBeenCalled();

  mockEnv.online = true;
  await view.rerender(frame());
  await flush();
  expect(ack).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('security-notice-banner')).toBeNull();
});

it('keeps the banner when the ack fails on a live network, and the next foreground retries', async () => {
  ack.mockResolvedValueOnce({ ok: false, failure: 'failed' });
  await renderFrame();
  await act(async () => fireEvent.press(screen.getByRole('button', { name: 'I’ve read this' })));
  await flush();
  expect(screen.getByText(FAILED_COPY).props.accessibilityLiveRegion).toBe('polite');
  await act(async () => appStateListener?.('active'));
  await flush();
  expect(screen.queryByTestId('security-notice-banner')).toBeNull();
});

it('shows nothing, and no error, on a server that has no notice RPC yet', async () => {
  fetchNotice.mockResolvedValue({ ok: false, failure: 'unavailable' });
  await renderFrame();
  expect(screen.queryByTestId('security-notice-banner')).toBeNull();
  expect(screen.queryByText(FAILED_COPY)).toBeNull();
  expect(screen.getByTestId('probe')).toHaveTextContent('top:47');
});

it('shows nothing when there is no live notice', async () => {
  fetchNotice.mockResolvedValue({ ok: true, value: null });
  await renderFrame();
  expect(screen.queryByTestId('security-notice-banner')).toBeNull();
});

it('offers the full notice only for a link on our own domains, and opens it', async () => {
  fetchNotice.mockResolvedValue({ ok: true, value: { ...NOTICE, url: 'https://goodparts.ai/notice' } });
  await renderFrame();
  await act(async () => fireEvent.press(screen.getByRole('link', { name: 'Read the full notice' })));
  expect(Linking.openURL).toHaveBeenCalledWith('https://goodparts.ai/notice');
});

it('records a link that would not open, and keeps the banner', async () => {
  (Linking.openURL as jest.Mock).mockRejectedValueOnce(new Error('no handler'));
  fetchNotice.mockResolvedValue({ ok: true, value: { ...NOTICE, url: 'https://goodparts.ai/notice' } });
  await renderFrame();
  await act(async () => fireEvent.press(screen.getByRole('link', { name: 'Read the full notice' })));
  await flush();
  expect(jest.requireMock('../../../services/sentry').addAppBreadcrumb).toHaveBeenCalled();
  expect(screen.getByTestId('security-notice-banner')).toBeTruthy();
});

it('shows no link for a URL on another host', async () => {
  fetchNotice.mockResolvedValue({ ok: true, value: { ...NOTICE, url: 'https://evil.example/notice' } });
  await renderFrame();
  expect(screen.queryByRole('link')).toBeNull();
});

it('hands a screen laying out its own Modal the window’s insets, and the ordinary ones outside the frame', async () => {
  await renderFrame(<WindowInsetProbe />);
  expect(screen.getByTestId('window-probe')).toHaveTextContent('top:47');
  await render(
    <ModalSafeArea>
      <WindowInsetProbe />
    </ModalSafeArea>,
  );
  expect(screen.getByTestId('window-probe')).toHaveTextContent('top:47');
});
