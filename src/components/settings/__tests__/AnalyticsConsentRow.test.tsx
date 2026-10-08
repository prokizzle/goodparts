import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AnalyticsConsentRow } from '../AnalyticsConsentRow';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
import type { AnalyticsConsentState } from '../../../services/analyticsConsentState';
import {
  grantAnalyticsConsent,
  pendingAnalyticsIntent,
  revokeAnalyticsConsent,
} from '../../../services/analyticsConsentActions';

let mockState: AnalyticsConsentState = 'none';
let mockListeners: ((next: AnalyticsConsentState) => void)[] = [];
jest.mock('../../../services/analyticsConsent', () => ({
  analyticsConsentState: () => mockState,
  onAnalyticsConsentChange: (listener: (next: AnalyticsConsentState) => void) => {
    mockListeners.push(listener);
    return () => {
      mockListeners = mockListeners.filter((l) => l !== listener);
    };
  },
}));
jest.mock('../../../services/analyticsConsentActions', () => ({
  grantAnalyticsConsent: jest.fn(),
  pendingAnalyticsIntent: jest.fn(),
  revokeAnalyticsConsent: jest.fn(),
}));
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: () => () => {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const UID = '33333333-3333-4333-8333-333333333333';
const mockGrant = grantAnalyticsConsent as jest.Mock;
const mockRevoke = revokeAnalyticsConsent as jest.Mock;
const mockPending = pendingAnalyticsIntent as jest.Mock;
const toggle = () => screen.getByLabelText('Usage analytics');

beforeEach(() => {
  jest.clearAllMocks();
  mockState = 'none';
  mockListeners = [];
  mockPending.mockResolvedValue(null);
  mockGrant.mockResolvedValue(true);
  mockRevoke.mockResolvedValue(true);
});

describe('AnalyticsConsentRow', () => {
  it('shows the current grant, and follows the gate as it changes', async () => {
    mockState = 'granted';
    await render(<AnalyticsConsentRow uid={UID} paused={false} />);
    await waitFor(() => expect(mockPending).toHaveBeenCalledWith(UID));
    expect(toggle().props.value).toBe(true);

    await act(async () => {
      for (const listener of mockListeners) listener('withdrawn');
    });
    expect(toggle().props.value).toBe(false);
    expect(screen.getByText('Off. Nothing is sent to PostHog.')).toBeTruthy();
  });

  it('asks with the signed disclosure before turning on, and grants only on Allow', async () => {
    await render(<AnalyticsConsentRow uid={UID} paused={false} />);
    await fireEvent(toggle(), 'valueChange', true);
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();
    expect(mockGrant).not.toHaveBeenCalled();

    mockPending.mockResolvedValue({ kind: 'grant', at: 1, version: 'v', channel: 'app_settings' });
    await fireEvent.press(screen.getByRole('button', { name: 'Allow' }));

    await waitFor(() => expect(mockGrant).toHaveBeenCalledWith(UID, 'app_settings'));
    await waitFor(() => expect(screen.queryByText(ANALYTICS_DISCLOSURE_TEXT)).toBeNull());
    expect(toggle().props.value).toBe(true);
    expect(screen.getByText('On. Sending starts once GoodParts reaches our server.')).toBeTruthy();
  });

  it('turns nothing on at Not now', async () => {
    await render(<AnalyticsConsentRow uid={UID} paused={false} />);
    await fireEvent(toggle(), 'valueChange', true);
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(ANALYTICS_DISCLOSURE_TEXT)).toBeNull();
    expect(mockGrant).not.toHaveBeenCalled();
    expect(toggle().props.value).toBe(false);
  });

  it('turns off at once and revokes', async () => {
    mockState = 'granted';
    let finish: (saved: boolean) => void = () => {};
    mockRevoke.mockImplementationOnce(() => new Promise<boolean>((r) => { finish = r; }));
    await render(<AnalyticsConsentRow uid={UID} paused={false} />);

    await fireEvent(toggle(), 'valueChange', false);
    expect(mockRevoke).toHaveBeenCalledWith(UID);
    expect(toggle().props.value).toBe(false);
    expect(toggle().props.disabled).toBe(true);

    mockState = 'declined';
    await act(async () => finish(true));
    await waitFor(() => expect(toggle().props.disabled).toBe(false));
    expect(toggle().props.value).toBe(false);
  });

  it('says when a change could not be saved', async () => {
    mockState = 'granted';
    mockRevoke.mockResolvedValueOnce(false);
    await render(<AnalyticsConsentRow uid={UID} paused={false} />);
    await fireEvent(toggle(), 'valueChange', false);
    await waitFor(() => expect(screen.getByText(/Couldn’t save that change/)).toBeTruthy());
  });

  it('is off and cannot be switched under a withdrawal', async () => {
    mockState = 'withdrawn';
    await render(<AnalyticsConsentRow uid={UID} paused />);
    expect(toggle().props.value).toBe(false);
    expect(toggle().props.disabled).toBe(true);
    expect(screen.getByText(/withdrawal is in force/)).toBeTruthy();
  });

  it('can still be turned off while the account controls are unknown, but not turned on', async () => {
    mockState = 'granted';
    await render(<AnalyticsConsentRow uid={UID} paused={null} />);
    await waitFor(() => expect(mockPending).toHaveBeenCalledWith(UID));
    expect(toggle().props.value).toBe(true);
    expect(toggle().props.disabled).toBe(false);

    mockState = 'declined';
    await fireEvent(toggle(), 'valueChange', false);
    expect(mockRevoke).toHaveBeenCalledWith(UID);
    await waitFor(() => expect(toggle().props.disabled).toBe(true));
    expect(toggle().props.value).toBe(false);
    expect(screen.getByText(/once your account controls load/)).toBeTruthy();
  });
});
