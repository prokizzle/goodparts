import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { OnboardingAnalyticsConsent } from '../OnboardingAnalyticsConsent';
import { ONBOARDING_IN_FORCE_CAPTION, ONBOARDING_IN_FORCE_CONTINUE_LABEL } from '../OnboardingConsentInForce';
import { stepCopyFor } from '../onboardingCopy';
import {
  CONSENT_ALLOW_LABEL,
  CONSENT_NOT_NOW_LABEL,
  CONSENT_SAVE_FAILED_MESSAGE,
} from '../../consent/ConsentChoiceButtons';
import { ANALYTICS_SHEET_TITLE } from '../../consent/AnalyticsConsentSheet';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
import {
  declineAnalyticsConsent,
  grantAnalyticsConsent,
  pendingAnalyticsIntent,
} from '../../../services/analyticsConsentActions';
import {
  analyticsConsentState,
  onAnalyticsConsentChange,
  onAnalyticsLedgerApplied,
} from '../../../services/analyticsConsent';
import { CLOUD_DISCLOSURE_TITLE } from '../../../services/cloudDisclosure';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: () => () => {} }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../services/analyticsConsentActions', () => ({
  declineAnalyticsConsent: jest.fn(),
  grantAnalyticsConsent: jest.fn(),
  pendingAnalyticsIntent: jest.fn(),
}));
jest.mock('../../../services/analyticsConsent', () => ({
  analyticsConsentState: jest.fn(),
  onAnalyticsConsentChange: jest.fn(),
  onAnalyticsLedgerApplied: jest.fn(),
}));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ uid: 'u1' }) },
}));

const mockGrant = grantAnalyticsConsent as jest.Mock;
const mockDecline = declineAnalyticsConsent as jest.Mock;
const mockOnChange = onAnalyticsConsentChange as jest.Mock;
const mockOnLedger = onAnalyticsLedgerApplied as jest.Mock;
const mockPending = pendingAnalyticsIntent as jest.Mock;
const mockState = analyticsConsentState as jest.Mock;
const PENDING_GRANT = { kind: 'grant', at: 1, version: 'v', channel: 'app_onboarding', seen: [] };
const copy = stepCopyFor('analytics_consent');
const allow = () => screen.getByRole('button', { name: CONSENT_ALLOW_LABEL });
const notNow = () => screen.getByRole('button', { name: CONSENT_NOT_NOW_LABEL });
/** Renders the card and waits for its read, after which it offers its answers. */
async function card(onNext: () => void = jest.fn()) {
  const view = await render(<OnboardingAnalyticsConsent onNext={onNext} />);
  await screen.findByRole('button', { name: CONSENT_ALLOW_LABEL });
  return view;
}
/** What the card subscribed to the consent state and the ledger with. */
const changeListener = () => mockOnChange.mock.calls[0][0] as () => void;
const ledgerListener = () => mockOnLedger.mock.calls[0][0] as () => void;

function heldGrant(): () => void {
  let settle: () => void = () => {};
  mockGrant.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = () => r(true); }));
  return () => settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGrant.mockResolvedValue(true);
  mockDecline.mockResolvedValue(true);
  mockOnChange.mockReturnValue(jest.fn());
  mockOnLedger.mockReturnValue(jest.fn());
  mockPending.mockResolvedValue(null);
  mockState.mockReturnValue('none');
});

describe('OnboardingAnalyticsConsent', () => {
  it('asks for analytics alone: the signed text whole, and two equal answers, neither chosen', async () => {
    await card();
    expect(screen.getByText(copy.eyebrow)).toBeTruthy();
    expect(screen.getByRole('header', { name: ANALYTICS_SHEET_TITLE })).toBeTruthy();
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();
    // Unbundled: nothing about the cloud consent on this card.
    expect(screen.queryByText(CLOUD_DISCLOSURE_TITLE)).toBeNull();
    expect(allow().props.style).toEqual(notNow().props.style);
  });

  it('Allow records the grant from onboarding for the account, then moves on', async () => {
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(allow());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockGrant).toHaveBeenCalledWith('u1', 'app_onboarding');
  });

  // A slow ledger never blocks: grantAnalyticsConsent resolves true at its deadline, still queued.
  // False means storage refused the grant, so the yes would be lost: the card stays to retry.
  it('stays with a Retry when the grant cannot be stored, and Retry grants again', async () => {
    mockGrant.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(allow());
    expect(await screen.findByText(CONSENT_SAVE_FAILED_MESSAGE)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
    expect(mockDecline).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockGrant).toHaveBeenCalledTimes(2);
    expect(mockGrant).toHaveBeenLastCalledWith('u1', 'app_onboarding');
    expect(mockDecline).not.toHaveBeenCalled();
    expect(screen.queryByText(CONSENT_SAVE_FAILED_MESSAGE)).toBeNull();
  });

  it('clears a failed grant\'s Retry when the person answers Not now instead', async () => {
    mockGrant.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(allow());
    await screen.findByText(CONSENT_SAVE_FAILED_MESSAGE);
    await fireEvent.press(notNow());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockDecline).toHaveBeenCalledWith('u1');
    expect(mockGrant).toHaveBeenCalledTimes(1);
  });

  // GOO-1102 review: a grant the card could not see yet must not outlive Not now.
  it('Not now declines for the account (revoking whatever may be in force), then moves on', async () => {
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(notNow());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockDecline).toHaveBeenCalledWith('u1');
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('stays with a Retry when the decline cannot be stored, and moves on once it is', async () => {
    mockDecline.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(notNow());
    expect(await screen.findByText(CONSENT_SAVE_FAILED_MESSAGE)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockDecline).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(CONSENT_SAVE_FAILED_MESSAGE)).toBeNull();
  });

  it('moves on from Not now only once the decline has stopped capture, and declines once', async () => {
    let settle: () => void = () => {};
    mockDecline.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = () => r(true); }));
    const onNext = jest.fn();
    const view = await card(onNext);
    await fireEvent.press(notNow());
    await fireEvent(notNow(), 'press');
    await fireEvent(allow(), 'press');
    expect(onNext).not.toHaveBeenCalled();
    expect(mockDecline).toHaveBeenCalledTimes(1);
    expect(mockGrant).not.toHaveBeenCalled();
    // Not shown as busy: only Allow's own save says that.
    expect(allow().props.accessibilityState).toMatchObject({ busy: false });
    settle();
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));

    mockDecline.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = () => r(true); }));
    await view.unmount();
    onNext.mockClear();
    await card(onNext);
    await fireEvent.press(notNow());
    await screen.unmount();
    settle();
    await new Promise((r) => setImmediate(r));
    expect(onNext).not.toHaveBeenCalled();
  });

  it('offers no answer until it knows whether one is in force', async () => {
    let settle: (v: unknown) => void = () => {};
    mockPending.mockReturnValueOnce(new Promise((r) => { settle = r; }));
    await render(<OnboardingAnalyticsConsent onNext={jest.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
    await act(async () => settle(null));
    expect(await screen.findByRole('button', { name: CONSENT_ALLOW_LABEL })).toBeTruthy();
  });

  it.each([
    ['the consent state changes', changeListener],
    ['the ledger answers', ledgerListener],
  ])('shows a grant read late as held when %s', async (_when, listener) => {
    await card();
    mockState.mockReturnValue('granted');
    await act(async () => listener()());
    expect(await screen.findByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
    expect(screen.queryByRole('button', { name: CONSENT_NOT_NOW_LABEL })).toBeNull();
  });

  it('keeps the latest read when an earlier one answers last, and stops listening once gone', async () => {
    let settleFirst: (v: unknown) => void = () => {};
    mockPending.mockReturnValueOnce(new Promise((r) => { settleFirst = r; }));
    const view = await render(<OnboardingAnalyticsConsent onNext={jest.fn()} />);
    mockPending.mockResolvedValueOnce(PENDING_GRANT);
    await act(async () => changeListener()());
    expect(await screen.findByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
    await act(async () => settleFirst(null));
    expect(screen.getByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
    const offState = mockOnChange.mock.results[0].value as jest.Mock;
    const offLedger = mockOnLedger.mock.results[0].value as jest.Mock;
    await view.unmount();
    expect(offState).toHaveBeenCalled();
    expect(offLedger).toHaveBeenCalled();
  });

  it('holds both answers while saving, and records once for a double tap', async () => {
    const onNext = jest.fn();
    const release = heldGrant();
    await card(onNext);
    await fireEvent.press(allow());
    expect(allow().props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await fireEvent(allow(), 'press');
    await fireEvent(notNow(), 'press');
    expect(mockGrant).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
  });

  it('does not move the flow after the step has gone', async () => {
    const onNext = jest.fn();
    const release = heldGrant();
    const view = await card(onNext);
    await fireEvent.press(allow());
    await view.unmount();
    release();
    await new Promise((r) => setImmediate(r));
    expect(onNext).not.toHaveBeenCalled();
  });

  describe('with the grant already in force (Back after answering)', () => {
    it.each([
      ['in the ledger', () => mockState.mockReturnValue('granted')],
      ['queued for it', () => mockPending.mockResolvedValue(PENDING_GRANT)],
    ])('holds a grant %s: a caption and Continue, which records nothing again', async (_where, arrange) => {
      arrange();
      const onNext = jest.fn();
      await render(<OnboardingAnalyticsConsent onNext={onNext} />);
      await waitFor(() => expect(screen.getByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy());
      expect(screen.queryByRole('button', { name: CONSENT_NOT_NOW_LABEL })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: ONBOARDING_IN_FORCE_CONTINUE_LABEL }));
      expect(onNext).toHaveBeenCalledTimes(1);
      expect(mockGrant).not.toHaveBeenCalled();
    });

    it('reads the queued intent of the account signed in', async () => {
      await render(<OnboardingAnalyticsConsent onNext={jest.fn()} />);
      await waitFor(() => expect(mockPending).toHaveBeenCalledWith('u1'));
    });

    it('falls back to the ledger when the queued intent cannot be read', async () => {
      mockPending.mockRejectedValue(new Error('storage'));
      mockState.mockReturnValue('granted');
      await render(<OnboardingAnalyticsConsent onNext={jest.fn()} />);
      await waitFor(() => expect(screen.getByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy());
    });

    it('ignores an answer that arrives after the step has gone', async () => {
      let settle: (v: unknown) => void = () => {};
      mockPending.mockReturnValue(new Promise((r) => { settle = r; }));
      const view = await render(<OnboardingAnalyticsConsent onNext={jest.fn()} />);
      await view.unmount();
      settle(PENDING_GRANT);
      await new Promise((r) => setImmediate(r));
      expect(screen.queryByText(ONBOARDING_IN_FORCE_CAPTION)).toBeNull();
    });
  });
});
