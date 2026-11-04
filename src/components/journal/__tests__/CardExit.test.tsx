import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { Motion } from '../../../design-tokens/motion';
import { useReduceMotionLive } from '../../../hooks/useReduceMotionLive';
import { CardExit } from '../CardExit';

jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: jest.fn() }));
const reduceMotion = useReduceMotionLive as jest.Mock;

const card = (onDismiss: () => void) => (
  <CardExit onDismiss={onDismiss}>
    {(leave) => (
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={leave}>
        <Text>A card</Text>
      </Pressable>
    )}
  </CardExit>
);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

// goodparts-jss (MOT-07).
it('hands the card its leave, and dismisses after the fold when motion is allowed', async () => {
  reduceMotion.mockReturnValue(false);
  const onDismiss = jest.fn();
  await render(card(onDismiss));
  await fireEvent(screen.getByTestId('card-exit'), 'layout', { nativeEvent: { layout: { height: 120 } } });
  await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
  expect(onDismiss).not.toHaveBeenCalled();
  // Once it is leaving, a relayout does not reset the fold's starting height.
  await fireEvent(screen.getByTestId('card-exit'), 'layout', { nativeEvent: { layout: { height: 60 } } });
  await act(async () => { jest.advanceTimersByTime(Motion.gentle); });
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('dismisses at once under Reduce Motion', async () => {
  reduceMotion.mockReturnValue(true);
  const onDismiss = jest.fn();
  await render(card(onDismiss));
  await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByText('A card')).toBeTruthy();
});

// goodparts-gdq: a card its dismiss did not remove (a retire that failed) kept the fold's zero
// height and opacity, so it stayed on screen invisible.
it('shows a card again, at full size, when its dismiss leaves it in place', async () => {
  reduceMotion.mockReturnValue(false);
  const onDismiss = jest.fn();
  await render(card(onDismiss));
  await fireEvent(screen.getByTestId('card-exit'), 'layout', { nativeEvent: { layout: { height: 120 } } });
  await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
  await act(async () => { jest.advanceTimersByTime(Motion.gentle * 2); });
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('card-exit')).toHaveStyle({ opacity: 1, height: 'auto' });
});
