import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { OnboardingTranscription } from '../OnboardingTranscription';
import { STEP_COPY } from '../onboardingCopy';
import {
  saveCloudChoiceWithConsent,
  saveTranscriptionChoice,
} from '../../../services/transcriptionPreference';
import { prefetchWhisperModel } from '../../../services/recording';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/transcriptionPreference', () => ({
  saveTranscriptionChoice: jest.fn(),
  saveCloudChoiceWithConsent: jest.fn(),
}));
jest.mock('../../../services/recording', () => ({ prefetchWhisperModel: jest.fn() }));

const mockSaveChoice = saveTranscriptionChoice as jest.Mock;
const mockSaveCloud = saveCloudChoiceWithConsent as jest.Mock;
const mockPrefetch = prefetchWhisperModel as jest.Mock;

const SAVE_FAILED = /Couldn’t save your transcription choice/;
const option = (label: RegExp) => screen.getByRole('radio', { name: label });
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
  it('records Cloud and its consent in one write, then advances', async () => {
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(cta());

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockSaveCloud).toHaveBeenCalledWith(expect.any(Number));
    expect(mockSaveChoice).not.toHaveBeenCalled();
    expect(mockPrefetch).not.toHaveBeenCalled();
    expect(screen.queryByText(SAVE_FAILED)).toBeNull();
  });

  it('does not advance or download until the Private choice is written', async () => {
    const settle = heldSave(mockSaveChoice);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(option(/Private/));
    await fireEvent.press(cta());

    expect(mockSaveChoice).toHaveBeenCalledWith('onDevice');
    expect(onNext).not.toHaveBeenCalled();
    expect(mockPrefetch).not.toHaveBeenCalled();

    settle(true);
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  // Copilot on PR #382: the save was fired without waiting and the step advanced. A failed
  // write rolls the service's cache back to what storage held, which can be Cloud with consent
  // from an earlier pass through this step, so the next take went to the cloud silently.
  it('stays on the step with an inline error when Private fails to save, and Retry saves it', async () => {
    mockSaveChoice.mockResolvedValueOnce(false);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(option(/Private/));
    await fireEvent.press(cta());

    expect(await screen.findByText(SAVE_FAILED)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
    expect(mockPrefetch).not.toHaveBeenCalled();
    expect(option(/Private/).props.accessibilityState).toEqual({ checked: true, disabled: false });

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockSaveChoice).toHaveBeenCalledTimes(2);
    expect(mockSaveChoice).toHaveBeenLastCalledWith('onDevice');
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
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
  it('does not advance from a step the user already left, but still starts the download', async () => {
    const settle = heldSave(mockSaveChoice);
    const onNext = jest.fn();
    await render(<OnboardingTranscription onNext={onNext} />);
    await fireEvent.press(option(/Private/));
    await fireEvent.press(cta());
    await screen.unmount();

    settle(true);
    await flushPromises();
    expect(onNext).not.toHaveBeenCalled();
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });
});
