import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import TranscriptionSettingsScreen from '../../../../app/settings/transcription';
import { saveCloudChoiceWithConsent, saveTranscriptionChoice } from '../../../services/transcriptionPreference';
import { prefetchWhisperModel } from '../../../services/recording';
import { CLOUD_DISCLOSURE_SUMMARY } from '../../../services/cloudDisclosure';

// Exercises the screen as it will behave once on-device transcription ships selectable — a
// static per-file mock, not a per-test toggle, because the screen's OPTIONS list is computed
// once at module load from this flag (GOO-654 review). See TranscriptionScreen.test.tsx for the
// shipped v1 behavior with the real (false) flag.
jest.mock('../../../services/transcription/transcriberConfig', () => ({
  ON_DEVICE_TRANSCRIPTION_SELECTABLE: true,
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: () => () => {} }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../../services/transcriptionPreference', () => ({
  cachedTranscriptionPreference: () => ({ choice: 'cloud' }),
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

const option = (label: RegExp) => screen.getByRole('radio', { name: label });

beforeEach(() => {
  jest.clearAllMocks();
  mockSaveChoice.mockResolvedValue(true);
  mockSaveCloud.mockResolvedValue(true);
  mockPrefetch.mockResolvedValue(undefined);
});

describe('TranscriptionSettingsScreen, on-device selectable', () => {
  it('keeps the cloud disclosure on screen whichever engine is selected, beside the on-device note', async () => {
    await render(<TranscriptionSettingsScreen />);
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();
    expect(screen.getByText(/On-device transcription keeps audio on your phone/)).toBeTruthy();

    await fireEvent.press(option(/Private/));

    await waitFor(() => expect(mockPrefetch).toHaveBeenCalled());
    // Tapping Cloud from here is the grant, so the disclosure it hashes must already be visible.
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();
  });

  it('shows the disclosure before the Cloud tap that grants consent from on-device', async () => {
    await render(<TranscriptionSettingsScreen />);
    await fireEvent.press(option(/Private/));
    await waitFor(() => expect(mockPrefetch).toHaveBeenCalled());
    expect(mockSaveCloud).not.toHaveBeenCalled();
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();

    await fireEvent.press(option(/Cloud/));

    await waitFor(() => expect(mockSaveCloud).toHaveBeenCalledWith('u1', expect.any(Number), 'app_settings'));
  });

  it('saves Private and starts the model download', async () => {
    await render(<TranscriptionSettingsScreen />);
    await fireEvent.press(option(/Private/));

    await waitFor(() => expect(mockPrefetch).toHaveBeenCalled());
    expect(mockSaveChoice).toHaveBeenCalledWith('onDevice');
    expect(option(/Private/).props.accessibilityState).toEqual({ checked: true });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rolls the choice back when Cloud with consent fails to save', async () => {
    await render(<TranscriptionSettingsScreen />);
    await fireEvent.press(option(/Private/));
    await waitFor(() => expect(mockPrefetch).toHaveBeenCalled());
    mockSaveCloud.mockResolvedValueOnce(false);

    await fireEvent.press(option(/Cloud/));

    await waitFor(() => expect(screen.getByText(/Couldn’t save your transcription choice/)).toBeTruthy());
    expect(option(/Private/).props.accessibilityState).toEqual({ checked: true });
    // One transactional write, never a separate choice write that could land without consent.
    expect(mockSaveChoice).not.toHaveBeenCalledWith('cloud');
  });

  it('rolls the choice back with an inline error when saving fails', async () => {
    // The real saver resolves false on a failed AsyncStorage write; it never rejects.
    mockSaveChoice.mockResolvedValue(false);
    await render(<TranscriptionSettingsScreen />);
    await fireEvent.press(option(/Private/));

    await waitFor(() => expect(screen.getByText(/Couldn’t save your transcription choice/)).toBeTruthy());
    expect(option(/Cloud/).props.accessibilityState).toEqual({ checked: true });
    expect(mockPrefetch).not.toHaveBeenCalled();
  });

  it('keeps Private when only the download fails, and retries it', async () => {
    mockPrefetch.mockRejectedValueOnce(new Error('offline'));
    await render(<TranscriptionSettingsScreen />);
    await fireEvent.press(option(/Private/));

    await waitFor(() => expect(screen.getByText(/didn’t download/)).toBeTruthy());
    expect(option(/Private/).props.accessibilityState).toEqual({ checked: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mockPrefetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/didn’t download/)).toBeNull());
  });

  it('records cloud consent with the choice when switching back to Cloud', async () => {
    await render(<TranscriptionSettingsScreen />);
    await fireEvent.press(option(/Private/));
    await waitFor(() => expect(mockPrefetch).toHaveBeenCalled());
    await fireEvent.press(option(/Cloud/));

    await waitFor(() => expect(mockSaveCloud).toHaveBeenCalledWith('u1', expect.any(Number), 'app_settings'));
    expect(option(/Cloud/).props.accessibilityState).toEqual({ checked: true });
  });

  it('offers both Cloud and Private, and mentions on-device transcription in the footnote', async () => {
    await render(<TranscriptionSettingsScreen />);
    expect(screen.getByRole('radio', { name: /Cloud/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Private/ })).toBeTruthy();
    expect(screen.getAllByText(/on-device/i).length).toBeGreaterThan(0);
  });
});
