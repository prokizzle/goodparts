import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { OnboardingConsent, ONBOARDING_ALLOW_BOTH_LABEL, ONBOARDING_IN_FORCE_CAPTION } from '../OnboardingConsent';
import { STEP_COPY } from '../onboardingCopy';
import { CONSENT_LEARN_MORE_LABEL, CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { CLOUD_DISCLOSURE_FULL, CLOUD_DISCLOSURE_TITLE } from '../../../services/cloudDisclosure';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
import { grantAnalyticsConsent, pendingAnalyticsIntent } from '../../../services/analyticsConsentActions';
import { analyticsConsentState } from '../../../services/analyticsConsent';
import { loadTranscriptionPreference, saveCloudChoiceWithConsent } from '../../../services/transcriptionPreference';
import {
  CLOUD_CONSENT_VERSION,
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  type TranscriptionPreference,
} from '../../../services/transcriptionPreferenceState';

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
  grantAnalyticsConsent: jest.fn(),
  pendingAnalyticsIntent: jest.fn(),
}));
jest.mock('../../../services/analyticsConsent', () => ({ analyticsConsentState: jest.fn() }));
jest.mock('../../../services/transcriptionPreference', () => ({
  saveCloudChoiceWithConsent: jest.fn(),
  loadTranscriptionPreference: jest.fn(),
}));
// Every grant is recorded for the account signed in.
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ uid: 'u1' }) },
}));

const NOW = 1_780_000_000_000;
const mockAnalytics = grantAnalyticsConsent as jest.Mock;
const mockCollection = saveCloudChoiceWithConsent as jest.Mock;
const mockLoadPref = loadTranscriptionPreference as jest.Mock;
const mockAnalyticsState = analyticsConsentState as jest.Mock;
const mockPendingAnalytics = pendingAnalyticsIntent as jest.Mock;

const NO_GRANT: TranscriptionPreference = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
const COLLECTION_GRANTED: TranscriptionPreference = {
  ...DEFAULT_TRANSCRIPTION_PREFERENCE,
  choice: 'cloud',
  cloudConsents: { u1: { at: NOW - 1000, version: CLOUD_CONSENT_VERSION } },
};
const PENDING_ANALYTICS_GRANT = { kind: 'grant', at: NOW - 1000, version: 'v', channel: 'app_onboarding', seen: [] };
const allowBoth = () => screen.getByRole('button', { name: ONBOARDING_ALLOW_BOTH_LABEL });
const continueButton = () => screen.getByRole('button', { name: STEP_COPY[3].ctaLabel });
const toggle = (kind: 'collection' | 'analytics') => screen.getByRole('switch', { name: CONSENT_ROW_LABEL[kind] });

/** Holds the next collection grant open, so the test can look at the card mid-save. */
function heldCollection(result = true): () => void {
  let settle: () => void = () => {};
  mockCollection.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = () => r(result); }));
  return () => settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  mockAnalytics.mockResolvedValue(true);
  mockCollection.mockResolvedValue(true);
  mockLoadPref.mockResolvedValue(NO_GRANT);
  mockAnalyticsState.mockReturnValue('none');
  mockPendingAnalytics.mockResolvedValue(null);
});

afterEach(() => jest.restoreAllMocks());

describe('OnboardingConsent', () => {
  it('asks under its heading, with both toggles off by default (opt-in)', async () => {
    await render(<OnboardingConsent onNext={jest.fn()} />);
    expect(screen.getByRole('header', { name: STEP_COPY[3].headline })).toBeTruthy();
    expect(screen.getByText(STEP_COPY[3].eyebrow)).toBeTruthy();
    expect(screen.getByText(STEP_COPY[3].subCopy)).toBeTruthy();
    expect(toggle('collection').props.value).toBe(false);
    expect(toggle('analytics').props.value).toBe(false);
    expect(ONBOARDING_ALLOW_BOTH_LABEL).toBe('Allow both');
  });

  it('opens each disclosure’s complete text from its own Learn more, and reading grants nothing', async () => {
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);

    await fireEvent.press(screen.getByRole('link', { name: `${CONSENT_LEARN_MORE_LABEL}: ${CONSENT_ROW_LABEL.collection}` }));
    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    await fireEvent.press(screen.getByRole('link', { name: `${CONSENT_LEARN_MORE_LABEL}: ${CONSENT_ROW_LABEL.analytics}` }));
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();

    expect(mockCollection).not.toHaveBeenCalled();
    expect(mockAnalytics).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('Continue with both off records nothing and moves on', async () => {
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent.press(continueButton());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).not.toHaveBeenCalled();
    expect(mockAnalytics).not.toHaveBeenCalled();
  });

  it('Allow both turns both on, records each grant from onboarding, then moves on', async () => {
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent.press(allowBoth());

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    // Collection keeps today's onboarding grant: the cloud engine chosen with its consent, one write.
    expect(mockCollection).toHaveBeenCalledWith('u1', NOW, 'app_onboarding');
    expect(mockAnalytics).toHaveBeenCalledWith('u1', 'app_onboarding');
    expect(toggle('collection').props.value).toBe(true);
    expect(toggle('analytics').props.value).toBe(true);
  });

  it.each([
    ['collection', true, false],
    ['analytics', false, true],
  ] as const)('Continue records only what is on: %s', async (kind, collection, analytics) => {
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent(toggle(kind), 'valueChange', true);
    await fireEvent.press(continueButton());

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).toHaveBeenCalledTimes(collection ? 1 : 0);
    expect(mockAnalytics).toHaveBeenCalledTimes(analytics ? 1 : 0);
  });

  it('records nothing for a toggle turned on and then off again before Continue', async () => {
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent(toggle('collection'), 'valueChange', true);
    await fireEvent(toggle('analytics'), 'valueChange', true);
    await fireEvent(toggle('collection'), 'valueChange', false);
    await fireEvent(toggle('analytics'), 'valueChange', false);
    await fireEvent.press(continueButton());

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).not.toHaveBeenCalled();
    expect(mockAnalytics).not.toHaveBeenCalled();
  });

  it('holds both answers while saving, and records once for a double tap', async () => {
    const onNext = jest.fn();
    const release = heldCollection();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent.press(allowBoth());

    expect(allowBoth().props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(toggle('collection').props.disabled).toBe(true);
    await fireEvent(allowBoth(), 'press');
    await fireEvent(continueButton(), 'press');
    expect(mockCollection).toHaveBeenCalledTimes(1);

    release();
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockAnalytics).toHaveBeenCalledTimes(1);
  });

  it('stays with a Retry when the collection grant cannot be stored, recording no analytics until it is', async () => {
    mockCollection.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent.press(allowBoth());

    await waitFor(() => expect(screen.getByText(/Couldn’t save your choice/)).toBeTruthy());
    expect(onNext).not.toHaveBeenCalled();
    expect(mockAnalytics).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).toHaveBeenCalledTimes(2);
    expect(mockAnalytics).toHaveBeenCalledTimes(1);
  });

  it('moves on when the analytics grant could not be stored: analytics never blocks', async () => {
    mockAnalytics.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent(toggle('analytics'), 'valueChange', true);
    await fireEvent.press(continueButton());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
  });

  // Back from the next step remounts this card. Grants already recorded must show as on, and an
  // off switch must never look like it undid them: they are held, and turned off in Settings.
  describe('with grants already in force (Back after answering)', () => {
    it('shows a collection grant in force as on and held, and Continue does not record it again', async () => {
      mockLoadPref.mockResolvedValue(COLLECTION_GRANTED);
      const onNext = jest.fn();
      await render(<OnboardingConsent onNext={onNext} />);
      await waitFor(() => expect(toggle('collection').props.value).toBe(true));
      expect(toggle('collection').props.disabled).toBe(true);
      expect(toggle('analytics').props.value).toBe(false);
      expect(toggle('analytics').props.disabled).toBe(false);
      expect(screen.getByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
      await fireEvent.press(continueButton());
      await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
      expect(mockCollection).not.toHaveBeenCalled();
      expect(mockAnalytics).not.toHaveBeenCalled();
    });

    it.each([
      ['in the ledger', () => mockAnalyticsState.mockReturnValue('granted')],
      ['queued for it', () => mockPendingAnalytics.mockResolvedValue(PENDING_ANALYTICS_GRANT)],
    ])('shows an analytics grant %s as on and held', async (_where, arrange) => {
      arrange();
      const onNext = jest.fn();
      await render(<OnboardingConsent onNext={onNext} />);
      await waitFor(() => expect(toggle('analytics').props.value).toBe(true));
      expect(toggle('analytics').props.disabled).toBe(true);
      await fireEvent.press(continueButton());
      await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
      expect(mockAnalytics).not.toHaveBeenCalled();
    });

    it('reads the queued analytics intent of the account signed in', async () => {
      await render(<OnboardingConsent onNext={jest.fn()} />);
      await waitFor(() => expect(mockPendingAnalytics).toHaveBeenCalledWith('u1'));
    });

    it('Allow both records only what is not already in force', async () => {
      mockLoadPref.mockResolvedValue(COLLECTION_GRANTED);
      const onNext = jest.fn();
      await render(<OnboardingConsent onNext={onNext} />);
      await waitFor(() => expect(toggle('collection').props.value).toBe(true));
      await fireEvent.press(allowBoth());
      await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
      expect(mockCollection).not.toHaveBeenCalled();
      expect(mockAnalytics).toHaveBeenCalledWith('u1', 'app_onboarding');
    });

    it('Allow both, then Back: both show on and held, and nothing is recorded twice', async () => {
      const first = await render(<OnboardingConsent onNext={jest.fn()} />);
      await fireEvent.press(allowBoth());
      await waitFor(() => expect(mockAnalytics).toHaveBeenCalledTimes(1));
      await first.unmount();
      // What those two writes left behind.
      mockLoadPref.mockResolvedValue(COLLECTION_GRANTED);
      mockPendingAnalytics.mockResolvedValue(PENDING_ANALYTICS_GRANT);

      const onNext = jest.fn();
      await render(<OnboardingConsent onNext={onNext} />);
      await waitFor(() => expect(toggle('collection').props.value).toBe(true));
      expect(toggle('analytics').props.value).toBe(true);
      expect(toggle('collection').props.disabled).toBe(true);
      expect(toggle('analytics').props.disabled).toBe(true);
      await fireEvent(toggle('collection'), 'valueChange', false);
      await fireEvent.press(continueButton());
      await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
      expect(mockCollection).toHaveBeenCalledTimes(1);
      expect(mockAnalytics).toHaveBeenCalledTimes(1);
      expect(toggle('collection').props.value).toBe(true);
    });

    it('treats an unreadable state as nothing in force', async () => {
      mockLoadPref.mockRejectedValue(new Error('storage'));
      mockPendingAnalytics.mockRejectedValue(new Error('storage'));
      const onNext = jest.fn();
      await render(<OnboardingConsent onNext={onNext} />);
      await fireEvent.press(continueButton());
      await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
      expect(toggle('collection').props.disabled).toBe(false);
    });
  });

  it('does not move the flow after the step has gone', async () => {
    const onNext = jest.fn();
    const release = heldCollection();
    const view = await render(<OnboardingConsent onNext={onNext} />);
    await fireEvent.press(allowBoth());
    await view.unmount();
    release();
    await new Promise((r) => setImmediate(r));
    expect(onNext).not.toHaveBeenCalled();
  });
});
