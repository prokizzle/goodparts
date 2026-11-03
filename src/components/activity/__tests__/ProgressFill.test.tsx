import { render, screen } from '@testing-library/react-native';
import { withTiming } from 'react-native-reanimated';
import { Motion } from '../../../design-tokens/motion';
import { useReduceMotionLive } from '../../../hooks/useReduceMotionLive';
import { ProgressFill } from '../ProgressFill';

jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { ...actual, __esModule: true, default: actual.default, withTiming: jest.fn((value: number) => value) };
});

const reduceMotion = useReduceMotionLive as jest.Mock;
const timing = withTiming as jest.Mock;

beforeEach(() => jest.clearAllMocks());

// goodparts-jss (MOT-09): JobStatusCard and the activity strip drew a width that jumped.
it('eases to each new value over the standard transition', async () => {
  reduceMotion.mockReturnValue(false);
  const view = await render(<ProgressFill progress={0.2} color="#123456" />);
  await view.rerender(<ProgressFill progress={0.6} color="#123456" />);
  expect(timing).toHaveBeenLastCalledWith(0.6, expect.objectContaining({ duration: Motion.gentle }));
});

it.each([true, null])('jumps straight to the value when Reduce Motion reads %s', async (setting) => {
  reduceMotion.mockReturnValue(setting);
  const view = await render(<ProgressFill progress={0.2} color="#123456" />);
  await view.rerender(<ProgressFill progress={0.6} color="#123456" />);
  expect(timing).not.toHaveBeenCalled();
});

it('spans its track in the given colour and stays out of touch', async () => {
  reduceMotion.mockReturnValue(true);
  await render(<ProgressFill progress={1.4} color="#123456" style={{ height: 3 }} />);
  const fill = screen.getByTestId('progress-fill');
  expect(fill.props.pointerEvents).toBe('none');
  expect(fill).toHaveStyle({ height: 3, width: '100%', backgroundColor: '#123456' });
});
