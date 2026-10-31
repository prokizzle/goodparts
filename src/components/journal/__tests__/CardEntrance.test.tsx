import { Animated, Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { Motion } from '../../../design-tokens/motion';
import { CardEntrance } from '../CardEntrance';
import { CARD_ENTRANCE_STEP_MS } from '../cardEntranceMotion';

describe('CardEntrance (goodparts-5gj)', () => {
  let timing: jest.SpyInstance;
  beforeEach(() => {
    timing = jest.spyOn(Animated, 'timing');
  });
  afterEach(() => timing.mockRestore());

  const card = (key: string, reduceMotion = false, ready = true) => (
    <CardEntrance key={key} slot={2} reduceMotion={reduceMotion} ready={ready}>
      <Text>{key}</Text>
    </CardEntrance>
  );

  it('plays once on mount, at its slot, on the native driver', async () => {
    await render(card('a'));
    expect(screen.getByText('a')).toBeTruthy();
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing.mock.calls[0][1]).toMatchObject({
      toValue: 1,
      delay: 2 * CARD_ENTRANCE_STEP_MS,
      duration: Motion.gentle,
      useNativeDriver: true,
    });
  });

  it('does not replay on a re-render, a tab return keeping it mounted', async () => {
    await render(card('a'));
    await screen.rerender(card('a'));
    await screen.rerender(card('a', true));
    expect(timing).toHaveBeenCalledTimes(1);
  });

  it('plays again for a card the screen keys anew', async () => {
    await render(card('a'));
    await screen.rerender(card('b'));
    expect(timing).toHaveBeenCalledTimes(2);
  });

  it('holds the entrance until the screen has slid in, then plays it once', async () => {
    await render(card('a', false, false));
    expect(timing).not.toHaveBeenCalled();
    await screen.rerender(card('a', false, true));
    await screen.rerender(card('a', false, true));
    expect(timing).toHaveBeenCalledTimes(1);
  });

  it('under Reduce Motion fades without delay', async () => {
    await render(card('a', true));
    expect(timing.mock.calls[0][1]).toMatchObject({ delay: 0, duration: Motion.fast });
  });
});
