import React from 'react';
import { render, screen } from '@testing-library/react-native';

import TranscriptionSettingsScreen from '../../../../app/settings/transcription';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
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
});
