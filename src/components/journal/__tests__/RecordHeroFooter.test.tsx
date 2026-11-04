import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { RecordHeroFooter } from '../recordHero/RecordHeroFooter';

jest.mock('../../../theme/ThemeContext', () => {
  const colors = { accentText: '#7a5230', errorText: '#900' };
  // The real themed scale: the footer spreads its tokens (goodparts-v7i).
  const type = jest.requireActual('../../../design-tokens/typography').makeTypography(jest.requireActual('../../../design-tokens/colors').Colors);
  return { useTheme: () => ({ colors, type }) };
});
// The grant row asks the OS; the stub marks where it would render.
jest.mock('../../permissions/MicrophoneAccess', () => {
  const { Text } = jest.requireActual('react-native');
  return { MicrophoneAccess: () => <Text>Grant row</Text> };
});

const textAlign = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).textAlign;

it('centres the error and the hint by default, under a centred control', async () => {
  await render(<RecordHeroFooter error="Could not start recording" />);
  expect(textAlign('Could not start recording')).toBe('center');

  await screen.rerender(<RecordHeroFooter hint="Voice model is preparing" />);
  expect(textAlign('Voice model is preparing')).toBe('center');
});

// A prompt card's Record pill sits at the card's leading edge; a centred status under it read
// as belonging to the card rather than to the pill.
it('starts the error and the hint at the leading edge when asked, under a leading control', async () => {
  await render(<RecordHeroFooter error="Could not start recording" align="start" />);
  expect(textAlign('Could not start recording')).toBe('left');

  await screen.rerender(<RecordHeroFooter hint="Voice model is preparing" align="start" />);
  expect(textAlign('Voice model is preparing')).toBe('left');
});

it('marks an error as an alert, without a live region, and prefers it to a hint', async () => {
  await render(<RecordHeroFooter error="Could not start recording" hint="Voice model is preparing" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not start recording');
  // GOO-732: a failed start is spoken by the tap that raised it and a failed save by
  // RecordingProvider. A live region read both a second time on Android.
  expect(screen.getByRole('alert').props.accessibilityLiveRegion).toBeUndefined();
  expect(screen.queryByText('Voice model is preparing')).toBeNull();
});

it('shows the grant row for a denied microphone, and nothing with no status', async () => {
  await render(<RecordHeroFooter error="Microphone permission denied" />);
  expect(screen.getByText('Grant row')).toBeTruthy();

  await screen.rerender(<RecordHeroFooter />);
  expect(screen.toJSON()).toBeNull();
});
