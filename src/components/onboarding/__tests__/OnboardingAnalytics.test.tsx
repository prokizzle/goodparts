import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { OnboardingAnalytics } from '../OnboardingAnalytics';
import { STEP_COPY } from '../onboardingCopy';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
import { grantAnalyticsConsent } from '../../../services/analyticsConsentActions';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../services/analyticsConsentActions', () => ({ grantAnalyticsConsent: jest.fn() }));
// The grant is recorded for the account signed in.
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ uid: 'u1' }) },
}));

const mockGrant = grantAnalyticsConsent as jest.Mock;
const allow = () => screen.getByRole('button', { name: 'Allow' });
const notNow = () => screen.getByRole('button', { name: 'Not now' });

/** Holds the next grant open, so the test can look at the step mid-save. */
function heldGrant(): () => void {
  let settle: () => void = () => {};
  mockGrant.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = () => r(true); }));
  return () => settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGrant.mockResolvedValue(true);
});

describe('OnboardingAnalytics', () => {
  it('asks under its heading, with the signed disclosure word for word', async () => {
    await render(<OnboardingAnalytics onNext={jest.fn()} />);
    expect(screen.getByRole('header', { name: STEP_COPY[5].headline })).toBeTruthy();
    expect(screen.getByText(STEP_COPY[5].eyebrow)).toBeTruthy();
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();
  });

  it('moves on at Not now and records nothing', async () => {
    const onNext = jest.fn();
    await render(<OnboardingAnalytics onNext={onNext} />);
    await fireEvent.press(notNow());
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('records the grant for the signed-in account from onboarding, then moves on once the ledger took it', async () => {
    const onNext = jest.fn();
    const release = heldGrant();
    await render(<OnboardingAnalytics onNext={onNext} />);
    await fireEvent.press(allow());

    expect(mockGrant).toHaveBeenCalledWith('u1', 'app_onboarding');
    expect(allow().props.accessibilityState).toMatchObject({ busy: true });
    expect(onNext).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(allow().props.accessibilityState).toMatchObject({ busy: false });
  });

  it('moves on even when the grant could not be stored: declining or failing never blocks', async () => {
    mockGrant.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await render(<OnboardingAnalytics onNext={onNext} />);
    await fireEvent.press(allow());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
  });

  it('records once for a double tap', async () => {
    const onNext = jest.fn();
    const release = heldGrant();
    await render(<OnboardingAnalytics onNext={onNext} />);
    await fireEvent.press(allow());
    await fireEvent(allow(), 'press');
    expect(mockGrant).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
  });

  it('does not move the flow after the step has gone', async () => {
    const onNext = jest.fn();
    const release = heldGrant();
    const view = await render(<OnboardingAnalytics onNext={onNext} />);
    await fireEvent.press(allow());
    await view.unmount();
    release();
    await new Promise((r) => setImmediate(r));
    expect(onNext).not.toHaveBeenCalled();
  });
});
