import { act, renderHook } from '@testing-library/react-native';
import { Motion } from '../../../design-tokens/motion';
import { useReduceMotionLive } from '../../../hooks/useReduceMotionLive';
import { useCardExit } from '../useCardExit';

jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: jest.fn() }));
const reduceMotion = useReduceMotionLive as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  reduceMotion.mockReset();
});
afterEach(() => jest.useRealTimers());

// goodparts-jss (MOT-07): a dismissed home card left in one frame.
it('folds the card away on the standard transition, then dismisses it', async () => {
  reduceMotion.mockReturnValue(false);
  const onDismiss = jest.fn();
  const { result } = await renderHook(() => useCardExit(onDismiss));
  expect(result.current.leaving).toBeNull();

  await act(async () => { result.current.leave(); });
  expect(result.current.leaving).toEqual({ duration: Motion.gentle });
  expect(onDismiss).not.toHaveBeenCalled();

  await act(async () => { jest.advanceTimersByTime(Motion.gentle); });
  expect(onDismiss).toHaveBeenCalledTimes(1);
  // Still mounted: its dismiss did not take it away, so it shows again.
  expect(result.current.leaving).toBeNull();
});

it.each([true, null])('dismisses at once when Reduce Motion reads %s', async (setting) => {
  reduceMotion.mockReturnValue(setting);
  const onDismiss = jest.fn();
  const { result } = await renderHook(() => useCardExit(onDismiss));
  await act(async () => { result.current.leave(); });
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(result.current.leaving).toBeNull();
});

it('hands the dismiss what the card passed to leave', async () => {
  reduceMotion.mockReturnValue(false);
  const onDismiss = jest.fn();
  const { result } = await renderHook(() => useCardExit((id: string) => onDismiss(id)));
  await act(async () => { result.current.leave('prompt-7'); });
  await act(async () => { jest.advanceTimersByTime(Motion.gentle); });
  expect(onDismiss).toHaveBeenCalledWith('prompt-7');
});

it('dismisses once, however often the card is tapped while it leaves', async () => {
  reduceMotion.mockReturnValue(false);
  const onDismiss = jest.fn();
  const { result } = await renderHook(() => useCardExit(onDismiss));
  await act(async () => { result.current.leave(); });
  await act(async () => { result.current.leave(); });
  await act(async () => { jest.advanceTimersByTime(Motion.gentle); });
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('calls the latest dismiss handler when the exit ends', async () => {
  reduceMotion.mockReturnValue(false);
  const first = jest.fn();
  const second = jest.fn();
  const { result, rerender } = await renderHook((props: { onDismiss: () => void }) => useCardExit(props.onDismiss), {
    initialProps: { onDismiss: first },
  });
  await act(async () => { result.current.leave(); });
  await rerender({ onDismiss: second });
  await act(async () => { jest.advanceTimersByTime(Motion.gentle); });
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

it('drops a pending dismiss when the card goes away first', async () => {
  reduceMotion.mockReturnValue(false);
  const onDismiss = jest.fn();
  const { result, unmount } = await renderHook(() => useCardExit(onDismiss));
  await act(async () => { result.current.leave(); });
  await unmount();
  jest.advanceTimersByTime(Motion.gentle);
  expect(onDismiss).not.toHaveBeenCalled();
});

it('unmounts cleanly when it never left', async () => {
  reduceMotion.mockReturnValue(false);
  const { unmount } = await renderHook(() => useCardExit(jest.fn()));
  await unmount();
});
