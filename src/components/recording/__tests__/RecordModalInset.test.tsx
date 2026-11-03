import { Platform, StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { Spacing } from '../../../design-tokens/spacing';
import { RecordModal } from '../RecordModal';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => false }));
jest.mock('../../permissions/MicrophoneAccess', () => ({ MicrophoneAccess: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const props = {
  subject: { kind: 'part' as const, id: 'part-1', name: 'Planner', summary: null },
  recording: false, duration: 0, partialTranscript: '', error: null, hint: null,
  beginRecord: jest.fn(() => true), onClose: jest.fn(), onStop: jest.fn(),
};

/** The sheet's root: Close sits in the header, and the header in the root. */
async function rootPadding() {
  await render(<RecordModal {...props} />);
  const root = screen.getByLabelText('Close').parent!.parent!;
  return StyleSheet.flatten(root.props.style);
}

afterEach(() => jest.restoreAllMocks());

// goodparts-acg: the Reflect sheet is a pageSheet.
it('does not add the window top inset inside the iOS page sheet', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const style = await rootPadding();
  expect(style.paddingTop).toBe(Spacing.sm);
  expect(style.paddingBottom).toBe(34);
});

it('adds the window top inset on Android, where the sheet is full screen', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const style = await rootPadding();
  expect(style.paddingTop).toBe(59 + Spacing.sm);
});
