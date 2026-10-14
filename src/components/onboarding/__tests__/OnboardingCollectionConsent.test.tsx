import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import {
  COLLECTION_ALLOW_HINT,
  COLLECTION_NOT_NOW_HINT,
  OnboardingCollectionConsent,
} from '../OnboardingCollectionConsent';
import { ONBOARDING_IN_FORCE_CAPTION, ONBOARDING_IN_FORCE_CONTINUE_LABEL } from '../OnboardingConsentInForce';
import { stepCopyFor } from '../onboardingCopy';
import { CONSENT_ALLOW_LABEL, CONSENT_NOT_NOW_LABEL } from '../../consent/ConsentChoiceButtons';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_LINK_LABEL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
} from '../../../services/cloudDisclosure';
import {
  loadTranscriptionPreference,
  onTranscriptionPreferenceLanded,
  saveCloudChoiceWithConsent,
} from '../../../services/transcriptionPreference';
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
jest.mock('../../../services/transcriptionPreference', () => ({
  saveCloudChoiceWithConsent: jest.fn(),
  loadTranscriptionPreference: jest.fn(),
  onTranscriptionPreferenceLanded: jest.fn(),
}));
// Every grant is recorded for the account signed in.
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ uid: 'u1' }) },
}));

const NOW = 1_780_000_000_000;
const mockCollection = saveCloudChoiceWithConsent as jest.Mock;
const mockLoadPref = loadTranscriptionPreference as jest.Mock;
const mockOnLanded = onTranscriptionPreferenceLanded as jest.Mock;

const NO_GRANT: TranscriptionPreference = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
const COLLECTION_GRANTED: TranscriptionPreference = {
  ...DEFAULT_TRANSCRIPTION_PREFERENCE,
  choice: 'cloud',
  cloudConsents: { u1: { at: NOW - 1000, version: CLOUD_CONSENT_VERSION } },
};
const copy = stepCopyFor('collection_consent');
const allow = () => screen.getByRole('button', { name: CONSENT_ALLOW_LABEL });
const notNow = () => screen.getByRole('button', { name: CONSENT_NOT_NOW_LABEL });
/** Renders the card and waits for its read, after which it offers its answers. */
async function card(onNext: () => void = jest.fn()) {
  const view = await render(<OnboardingCollectionConsent onNext={onNext} />);
  await screen.findByRole('button', { name: CONSENT_ALLOW_LABEL });
  return view;
}
const landedListener = () => mockOnLanded.mock.calls[0][0] as () => void;

/** Holds the next grant open, so the test can look at the card mid-save. */
function heldCollection(result = true): () => void {
  let settle: () => void = () => {};
  mockCollection.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = () => r(result); }));
  return () => settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  mockCollection.mockResolvedValue(true);
  mockLoadPref.mockResolvedValue(NO_GRANT);
  mockOnLanded.mockReturnValue(jest.fn());
});

afterEach(() => jest.restoreAllMocks());

describe('OnboardingCollectionConsent', () => {
  it('shows the signed title and summary, its own line, and two equal answers, neither chosen', async () => {
    await card();
    expect(screen.getByText(copy.eyebrow)).toBeTruthy();
    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY)).toBeTruthy();
    expect(screen.getByText(copy.subCopy)).toBeTruthy();
    expect(allow().props.accessibilityHint).toBe(COLLECTION_ALLOW_HINT);
    expect(notNow().props.accessibilityHint).toBe(COLLECTION_NOT_NOW_HINT);
    // Equal weight: one style for both, so neither is the filled call to action.
    expect(allow().props.style).toEqual(notNow().props.style);
    expect(allow().props.accessibilityState).toMatchObject({ disabled: false, busy: false });
  });

  it('opens the full text from See details, and reading it grants nothing', async () => {
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(screen.getByRole('link', { name: CLOUD_DISCLOSURE_LINK_LABEL }));
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockCollection).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('Allow records the grant from onboarding for the account, then moves on', async () => {
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(allow());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).toHaveBeenCalledWith('u1', NOW, 'app_onboarding');
  });

  it('Not now records nothing and moves on', async () => {
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(notNow());
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).not.toHaveBeenCalled();
  });

  // GOO-1102 review: a grant that landed after the card was shown is never passed by as declined.
  it('holds a grant Not now finds on its fresh read, instead of moving on', async () => {
    const onNext = jest.fn();
    await card(onNext);
    mockLoadPref.mockResolvedValue(COLLECTION_GRANTED);
    await fireEvent.press(notNow());
    expect(await screen.findByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
    expect(mockCollection).not.toHaveBeenCalled();
  });

  it('reads once for a double tap on Not now, and never moves the flow after the step has gone', async () => {
    let settle: (pref: TranscriptionPreference) => void = () => {};
    const onNext = jest.fn();
    const view = await card(onNext);
    mockLoadPref.mockReturnValueOnce(new Promise<TranscriptionPreference>((r) => { settle = r; }));
    await fireEvent.press(notNow());
    await fireEvent(notNow(), 'press');
    await fireEvent(allow(), 'press');
    expect(mockCollection).not.toHaveBeenCalled();
    await view.unmount();
    settle(NO_GRANT);
    await new Promise((r) => setImmediate(r));
    expect(onNext).not.toHaveBeenCalled();
  });

  it('offers no answer until it knows whether one is in force', async () => {
    let settle: (pref: TranscriptionPreference) => void = () => {};
    mockLoadPref.mockReturnValueOnce(new Promise<TranscriptionPreference>((r) => { settle = r; }));
    await render(<OnboardingCollectionConsent onNext={jest.fn()} />);
    expect(screen.queryByRole('button', { name: CONSENT_ALLOW_LABEL })).toBeNull();
    await act(async () => settle(NO_GRANT));
    expect(await screen.findByRole('button', { name: CONSENT_ALLOW_LABEL })).toBeTruthy();
  });

  it('shows a grant that lands later as held, keeps the latest read, and stops listening once gone', async () => {
    let settleFirst: (pref: TranscriptionPreference) => void = () => {};
    mockLoadPref.mockReturnValueOnce(new Promise<TranscriptionPreference>((r) => { settleFirst = r; }));
    const view = await render(<OnboardingCollectionConsent onNext={jest.fn()} />);
    mockLoadPref.mockResolvedValue(COLLECTION_GRANTED);
    await act(async () => landedListener()());
    expect(await screen.findByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
    await act(async () => settleFirst(NO_GRANT));
    expect(screen.getByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy();
    const off = mockOnLanded.mock.results[0].value as jest.Mock;
    await view.unmount();
    expect(off).toHaveBeenCalled();
  });

  it('holds both answers while saving, and records once for a double tap', async () => {
    const onNext = jest.fn();
    const release = heldCollection();
    await card(onNext);
    await fireEvent.press(allow());
    expect(allow().props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(notNow().props.accessibilityState).toMatchObject({ busy: false, disabled: true });
    await fireEvent(allow(), 'press');
    await fireEvent(notNow(), 'press');
    expect(mockCollection).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
  });

  it('stays with a Retry when the grant cannot be stored', async () => {
    mockCollection.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await card(onNext);
    await fireEvent.press(allow());
    await waitFor(() => expect(screen.getByText(/Couldn’t save your choice/)).toBeTruthy());
    expect(onNext).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCollection).toHaveBeenCalledTimes(2);
  });

  it('does not move the flow after the step has gone', async () => {
    const onNext = jest.fn();
    const release = heldCollection();
    const view = await card(onNext);
    await fireEvent.press(allow());
    await view.unmount();
    release();
    await new Promise((r) => setImmediate(r));
    expect(onNext).not.toHaveBeenCalled();
  });

  // Back from a later step remounts this card. A grant already recorded is held, with no Not now
  // that could look like it undid it; it is turned off in Settings.
  describe('with the grant already in force (Back after answering)', () => {
    it('holds it: a caption and Continue, which records nothing again', async () => {
      mockLoadPref.mockResolvedValue(COLLECTION_GRANTED);
      const onNext = jest.fn();
      await render(<OnboardingCollectionConsent onNext={onNext} />);
      await waitFor(() => expect(screen.getByText(ONBOARDING_IN_FORCE_CAPTION)).toBeTruthy());
      expect(screen.queryByRole('button', { name: CONSENT_NOT_NOW_LABEL })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: ONBOARDING_IN_FORCE_CONTINUE_LABEL }));
      expect(onNext).toHaveBeenCalledTimes(1);
      expect(mockCollection).not.toHaveBeenCalled();
    });

    it('treats an unreadable preference as nothing in force', async () => {
      mockLoadPref.mockRejectedValue(new Error('storage'));
      await card();
      expect(allow()).toBeTruthy();
      expect(screen.queryByText(ONBOARDING_IN_FORCE_CAPTION)).toBeNull();
    });

    it('ignores an answer that arrives after the step has gone', async () => {
      let settle: (pref: TranscriptionPreference) => void = () => {};
      mockLoadPref.mockReturnValue(new Promise<TranscriptionPreference>((r) => { settle = r; }));
      const view = await render(<OnboardingCollectionConsent onNext={jest.fn()} />);
      await view.unmount();
      settle(COLLECTION_GRANTED);
      await new Promise((r) => setImmediate(r));
      expect(screen.queryByText(ONBOARDING_IN_FORCE_CAPTION)).toBeNull();
    });
  });
});
