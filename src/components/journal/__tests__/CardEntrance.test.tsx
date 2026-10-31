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

  const card = (key: string, { reduceMotion = false, ready = true, slot = 2 } = {}) => (
    <CardEntrance key={key} slot={slot} reduceMotion={reduceMotion} ready={ready}>
      <Text>{key}</Text>
    </CardEntrance>
  );
  /** The wrapper around the card's text, found even while a screen reader could not. */
  const wrapper = (key: string) => screen.getByText(key, { includeHiddenElements: true }).parent!;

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
    await screen.rerender(card('a', { reduceMotion: true }));
    expect(timing).toHaveBeenCalledTimes(1);
  });

  it('neither restarts nor reshapes a started entrance when its slot moves', async () => {
    await render(card('a'));
    await screen.rerender(card('a', { slot: 5 }));
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing.mock.calls[0][1]).toMatchObject({ delay: 2 * CARD_ENTRANCE_STEP_MS });
  });

  it('plays again for a card the screen keys anew', async () => {
    await render(card('a'));
    await screen.rerender(card('b'));
    expect(timing).toHaveBeenCalledTimes(2);
  });

  it('holds the entrance until the screen has slid in, then plays it once', async () => {
    await render(card('a', { ready: false }));
    expect(timing).not.toHaveBeenCalled();
    await screen.rerender(card('a'));
    await screen.rerender(card('a'));
    expect(timing).toHaveBeenCalledTimes(1);
  });

  it('starts from the slot it holds when the screen has slid in, not the one it mounted at', async () => {
    await render(card('a', { ready: false }));
    // A card arriving above during the hold moves this one down a slot.
    await screen.rerender(card('a', { ready: false, slot: 3 }));
    await screen.rerender(card('a', { slot: 3 }));
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing.mock.calls[0][1]).toMatchObject({ delay: 3 * CARD_ENTRANCE_STEP_MS });
  });

  it('takes no taps and no screen-reader focus while held, and both once it may show', async () => {
    await render(card('a', { ready: false }));
    expect(wrapper('a').props).toMatchObject({
      pointerEvents: 'none',
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
    await screen.rerender(card('a'));
    expect(wrapper('a').props).toMatchObject({
      pointerEvents: 'auto',
      accessibilityElementsHidden: false,
      importantForAccessibility: 'auto',
    });
  });

  it('under Reduce Motion fades without delay', async () => {
    await render(card('a', { reduceMotion: true }));
    expect(timing.mock.calls[0][1]).toMatchObject({ delay: 0, duration: Motion.fast });
  });
});
