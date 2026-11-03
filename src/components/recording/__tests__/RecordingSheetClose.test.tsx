import { fireEvent, render, screen } from '@testing-library/react-native';
import { Motion } from '../../../design-tokens/motion';

// goodparts-jss (MOT-02). Gorhom's sheet is native-driven, so it is a stub that records the
// imperative close and the props it was given; the test plays the library's part.
const mockClose = jest.fn();
let mockSheetProps: Record<string, unknown> = {};
jest.mock('@gorhom/bottom-sheet', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const BottomSheet = React.forwardRef((props: Record<string, unknown> & { children?: unknown }, ref: unknown) => {
    mockSheetProps = props;
    React.useImperativeHandle(ref, () => ({ close: mockClose, snapToIndex: jest.fn() }));
    return React.createElement(View, null, props.children);
  });
  return { __esModule: true, default: BottomSheet, BottomSheetScrollView: View };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../RecordingWaveform', () => ({ RecordingWaveform: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const { RecordingSheet, RECORDING_SHEET_CLOSE_ANIMATION } = jest.requireActual<typeof import('../RecordingSheet')>(
  '../RecordingSheet',
);

const sheet = (props: { closing?: boolean; onStop?: () => void; onClosed?: () => void }) => (
  <RecordingSheet audioLevel={{ current: null }} durationLabel="0:42" onStop={props.onStop ?? jest.fn()} {...props} />
);

beforeEach(() => {
  jest.clearAllMocks();
  mockSheetProps = {};
});

it('stays docked while the take is live', async () => {
  const onStop = jest.fn();
  await render(sheet({ onStop }));
  expect(mockClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Stop recording'));
  expect(onStop).toHaveBeenCalledTimes(1);
});

it('slides down on the standard timing curve once the take has ended, and reports when it is gone', async () => {
  const onClosed = jest.fn();
  const view = await render(sheet({ onClosed }));
  await view.rerender(sheet({ onClosed, closing: true }));
  expect(mockClose).toHaveBeenCalledWith(RECORDING_SHEET_CLOSE_ANIMATION);
  expect(RECORDING_SHEET_CLOSE_ANIMATION.duration).toBe(Motion.gentle);
  // A timing config, not a spring one (DESIGN.md: no springs).
  expect(RECORDING_SHEET_CLOSE_ANIMATION).not.toHaveProperty('damping');
  expect(mockSheetProps.onClose).toBe(onClosed);
});

it('stops nothing while it slides away', async () => {
  const onStop = jest.fn();
  await render(sheet({ onStop, closing: true }));
  await fireEvent.press(screen.getByLabelText('Stop recording'));
  expect(onStop).not.toHaveBeenCalled();
});
