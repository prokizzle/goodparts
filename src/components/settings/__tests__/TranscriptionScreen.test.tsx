import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import TranscriptionSettingsScreen from '../../../../app/settings/transcription';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_FULL_TITLE,
  CLOUD_DISCLOSURE_LINK_LABEL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
} from '../../../services/cloudDisclosure';
import { saveCloudChoiceWithConsent, saveTranscriptionChoice } from '../../../services/transcriptionPreference';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => {});
jest.mock('../../../utils/accessibilityFocus', () => ({
  focusAccessibilityLater: (ref: { current: unknown }) => mockFocusLater(ref),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../../services/transcriptionPreference', () => ({
  cachedTranscriptionPreference: () => ({ choice: 'onDevice' }),
  saveTranscriptionChoice: jest.fn(),
  saveCloudChoiceWithConsent: jest.fn(),
}));
jest.mock('../../../services/recording', () => ({ prefetchWhisperModel: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: { getState: () => ({ uid: 'u1' }) },
}));

const option = (label: RegExp) => screen.getByRole('radio', { name: label });

/**
 * v1's shipped config: `ON_DEVICE_TRANSCRIPTION_SELECTABLE` is `false`
 * (src/services/transcription/transcriberConfig.ts), so this file exercises the real flag
 * rather than mocking it. GOO-654 review: the screen used to still render the Private option and
 * describe it in the footnote here, contradicting the resolver that ignores a stored on-device
 * choice while the flag is off. See TranscriptionScreenOnDeviceSelectable.test.tsx for the
 * behavior once the flag is on.
 */
describe('TranscriptionSettingsScreen, on-device NOT selectable (v1, the shipped default)', () => {
  it('offers only Cloud, checked regardless of a stored on-device choice, and never mentions on-device transcription', async () => {
    await render(<TranscriptionSettingsScreen />);

    expect(option(/Cloud/).props.accessibilityState).toEqual({ checked: true });
    expect(screen.queryByRole('radio', { name: /Private/ })).toBeNull();
    expect(screen.queryByText(/on-device/i)).toBeNull();
  });

  it('discloses cloud transcription through the shared notice, and its full text in a sheet', async () => {
    await render(<TranscriptionSettingsScreen />);

    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL)).toBeNull();

    await fireEvent.press(screen.getByRole('link', { name: CLOUD_DISCLOSURE_LINK_LABEL }));
    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_FULL_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL_TITLE)).toBeNull();
    // Reading the disclosure is not choosing an engine.
    expect(saveCloudChoiceWithConsent).not.toHaveBeenCalled();
    expect(saveTranscriptionChoice).not.toHaveBeenCalled();
  });
  it('returns focus to See details after every dismissal of the sheet, Close or back/swipe', async () => {
    mockFocusLater.mockClear();
    await render(<TranscriptionSettingsScreen />);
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
});
