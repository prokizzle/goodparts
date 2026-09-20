import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { RecordModal } from '../RecordModal';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => false }));
jest.mock('../../permissions/MicrophoneAccess', () => ({ MicrophoneAccess: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const props = {
  subject: { kind: 'part' as const, id: 'part-1', name: 'Planner', summary: null },
  recording: false, duration: 0, partialTranscript: '', error: null, hint: null,
};

it('starts a reflection from the idle mic button with its subject', async () => {
  const beginRecord = jest.fn(() => true);
  const onClose = jest.fn();
  await render(<RecordModal {...props} beginRecord={beginRecord} onClose={onClose} onStop={jest.fn()} />);
  await fireEvent.press(screen.getByLabelText('Start recording'));
  expect(beginRecord).toHaveBeenCalledWith(null, { subject: { kind: 'part', id: 'part-1' } });
  expect(onClose).not.toHaveBeenCalled();
});

it('shows the opening message without a live timer and cancels without another start', async () => {
  const beginRecord = jest.fn(() => true);
  const onStop = jest.fn();
  const onClose = jest.fn();
  await render(<RecordModal {...props} opening beginRecord={beginRecord} onClose={onClose} onStop={onStop} />);
  expect(screen.getByText('Opening the mic. Please wait before speaking.')).toBeTruthy();
  expect(screen.queryByText('0:00')).toBeNull();
  expect(screen.queryByText('RECORDING')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Cancel recording'));
  expect(onStop).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(beginRecord).not.toHaveBeenCalled();
});
