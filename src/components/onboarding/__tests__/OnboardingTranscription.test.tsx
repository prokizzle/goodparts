import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { OnboardingTranscription } from '../OnboardingTranscription';
import { STEP_COPY } from '../onboardingCopy';
import {
  saveCloudChoiceWithConsent,
  saveTranscriptionChoice,
} from '../../../services/transcriptionPreference';
import { prefetchWhisperModel } from '../../../services/recording';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_FULL_TITLE,
  CLOUD_DISCLOSURE_LINK_LABEL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
} from '../../../services/cloudDisclosure';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => {});
jest.mock('../../../utils/accessibilityFocus', () => ({
  focusAccessibilityLater: (ref: { current: unknown }) => mockFocusLater(ref),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/transcriptionPreference', () => ({
  saveTranscriptionChoice: jest.fn(),
  saveCloudChoiceWithConsent: jest.fn(),
}));
jest.mock('../../../services/recording', () => ({ prefetchWhisperModel: jest.fn() }));
// Consent is recorded for the account signed in (GOO-654).
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ uid: 'u1' }) },
}));

const mockSaveChoice = saveTranscriptionChoice as jest.Mock;
const mockSaveCloud = saveCloudChoiceWithConsent as jest.Mock;
const mockPrefetch = prefetchWhisperModel as jest.Mock;

const SAVE_FAILED = /Couldn’t save your transcription choice/;
// Reversibility of the v1 gate is proven where it is pure and cheap — see the
// `onDeviceSelectable` cases in transcriptionPreferenceState.test.ts and registry.test.ts.
// Re-importing this component under a flipped constant would need a second module graph,
// which gives React a second copy of itself and a null hooks dispatcher.
const cta = () => screen.getByRole('button', { name: STEP_COPY[3].ctaLabel });
const flushPromises = () => new Promise((r) => setImmediate(r));

/** Holds the next call of a saver open, so the test can look at the step mid-write. */
function heldSave(saver: jest.Mock): (landed: boolean) => void {
  let settle: (landed: boolean) => void = () => {};
  saver.mockImplementationOnce(() => new Promise<boolean>((r) => { settle = r; }));
  return (landed) => settle(landed);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSaveChoice.mockResolvedValue(true);
  mockSaveCloud.mockResolvedValue(true);
  mockPrefetch.mockResolvedValue(undefined);
});

describe('OnboardingTranscription', () => {
  it('discloses through the shared notice: exactly the hashed title and summary', async () => {
    await render(<OnboardingTranscription onNext={jest.fn()} />);

    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL)).toBeNull();
  });

  it('opens and closes the full disclosure in a sheet without saving or advancing', async () => {
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);

    await fireEvent.press(screen.getByRole('link', { name: CLOUD_DISCLOSURE_LINK_LABEL }));
    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_FULL_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL_TITLE)).toBeNull();

    expect(mockSaveCloud).not.toHaveBeenCalled();
    expect(mockSaveChoice).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });


  it('returns focus to See details after every dismissal of the sheet, Close or back/swipe', async () => {
    await render(<OnboardingTranscription onNext={jest.fn()} />);
    const openFull = () => fireEvent.press(screen.getByRole('link', { name: CLOUD_DISCLOSURE_LINK_LABEL }));

    // Each opening focuses the sheet's heading; each dismissal must focus the link again.
    await openFull();
    expect(mockFocusLater).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockFocusLater).toHaveBeenCalledTimes(2);

    // Android back and the iOS page-sheet swipe both arrive as requestClose.
    await openFull();
    await fireEvent(screen.getByTestId('cloud-disclosure-sheet'), 'requestClose');
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL_TITLE)).toBeNull();
    expect(mockFocusLater).toHaveBeenCalledTimes(4);

    await openFull();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockFocusLater).toHaveBeenCalledTimes(6);
  });

  it('records Cloud and its consent in one write, then advances', async () => {
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockSaveCloud).toHaveBeenCalledWith('u1', expect.any(Number), 'app_onboarding');
    expect(mockSaveChoice).not.toHaveBeenCalled();
    expect(mockPrefetch).not.toHaveBeenCalled();
    expect(screen.queryByText(SAVE_FAILED)).toBeNull();
  });

  // v1 (GOO-574): on-device is not selectable, so the step has nothing to choose between. It
  // stays in the flow as the PRIMARY consent surface — removing it would push every user onto
  // the just-in-time modal — and renders as disclosure instead.
  it('offers no engine choice, and never touches the on-device path', async () => {
    await render(<OnboardingTranscription onNext={jest.fn()} />);

    // Not a radio: announcing an unchangeable control as a selected radio tells a VoiceOver
    // user there is a decision to make.
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByText(/Private/)).toBeNull();
    expect(screen.queryByText(/148 MB/)).toBeNull();
    expect(screen.getByText('Cloud')).toBeTruthy();
  });

  it('does not advance until the consent write lands', async () => {
    const settle = heldSave(mockSaveCloud);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());

    expect(mockSaveCloud).toHaveBeenCalledWith('u1', expect.any(Number), 'app_onboarding');
    expect(onNext).not.toHaveBeenCalled();

    settle(true);
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    // The ~148 MB download is the whole reason this gate exists: it must not start.
    expect(mockPrefetch).not.toHaveBeenCalled();
    expect(mockSaveChoice).not.toHaveBeenCalled();
  });

  // Copilot on PR #382: the save was fired without waiting and the step advanced. A failed
  // write rolls the service's cache back to what storage held, which can be Cloud with consent
  // from an earlier pass through this step, so the next take went to the cloud silently.
  it('stays on the step with an inline error when the write fails, and Retry saves it', async () => {
    mockSaveCloud.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());

    expect(await screen.findByText(SAVE_FAILED)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockSaveCloud).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(SAVE_FAILED)).toBeNull();
  });

  it('stays on the step when Cloud with consent fails to save', async () => {
    mockSaveCloud.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());

    expect(await screen.findByText(SAVE_FAILED)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('writes once and advances once for a second tap while the write is in flight', async () => {
    const settle = heldSave(mockSaveCloud);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());
    await fireEvent.press(cta());
    expect(mockSaveCloud).toHaveBeenCalledTimes(1);

    settle(true);
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    await flushPromises();
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  // Back or Skip in the step shell unmounts the step while its write is in flight. Advancing
  // then would move the flow on from whichever step the user went to.
  it('does not advance from a step the user already left', async () => {
    const settle = heldSave(mockSaveCloud);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());
    await screen.unmount();

    settle(true);
    await flushPromises();
    expect(onNext).not.toHaveBeenCalled();
  });
});
