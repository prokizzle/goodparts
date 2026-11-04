import { act, renderHook } from '@testing-library/react-native';
import {
  Animated,
  PanResponder,
  type GestureResponderEvent,
  type PanResponderCallbacks,
  type PanResponderGestureState,
} from 'react-native';
import { Motion } from '../../../design-tokens/motion';
import { HANDOFF_DISMISS_DISTANCE } from '../handoffSwipe';
import { useHandoffMotion } from '../useHandoffMotion';

// goodparts-jss (MOT-08). Each Animated.timing is recorded; the test decides when it finishes.
type Finish = (result: { finished: boolean }) => void;
interface Run {
  value: Animated.Value;
  config: Animated.TimingAnimationConfig;
  finish: (finished?: boolean) => void;
  stopped: boolean;
}
let runs: Run[] = [];
let timing: jest.SpyInstance;
let pan: jest.SpyInstance;
let lastPanConfig: PanResponderCallbacks | undefined;

beforeEach(() => {
  runs = [];
  lastPanConfig = undefined;
  const create = PanResponder.create.bind(PanResponder);
  pan = jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
    lastPanConfig = config;
    return create(config);
  });
  timing = jest.spyOn(Animated, 'timing').mockImplementation((value, config) => {
    let done: Finish | undefined;
    const run: Run = {
      value: value as Animated.Value,
      config,
      stopped: false,
      finish: (finished = true) => {
        if (finished) (value as Animated.Value).setValue(config.toValue as number);
        done?.({ finished });
      },
    };
    runs.push(run);
    return {
      start: (cb?: Finish) => {
        done = cb;
      },
      stop: () => {
        run.stopped = true;
        done?.({ finished: false });
      },
      reset: jest.fn(),
    };
  });
});

afterEach(() => {
  timing.mockRestore();
  pan.mockRestore();
});

const read = (value: Animated.Value | Animated.AnimatedAddition) =>
  (value as unknown as { __getValue: () => number }).__getValue();

const gesture = (dy: number, vy = 0, dx = 0) => ({ dx, dy, vy }) as PanResponderGestureState;
const event = {} as GestureResponderEvent;

async function setup(reduceMotion: boolean | null, content: unknown = { id: 'take-1' }) {
  const dismiss = jest.fn();
  const hook = await renderHook(
    (props: { content: unknown; reduceMotion: boolean | null }) =>
      useHandoffMotion({ ...props, dismiss }),
    { initialProps: { content, reduceMotion } },
  );
  return { dismiss, hook };
}

describe('entering', () => {
  it('slides down in on a timing curve when motion is allowed', async () => {
    const { hook } = await setup(false);
    expect(runs).toHaveLength(1);
    expect(runs[0].config).toEqual(expect.objectContaining({ toValue: 1, duration: Motion.gentle }));
    expect(read(hook.result.current.style.opacity)).toBe(0);
    await act(async () => { runs[0].finish(); });
    expect(read(hook.result.current.style.opacity)).toBe(1);
    expect(read(hook.result.current.style.transform[0].translateY)).toBe(0);
  });

  it.each([true, null])('is simply there when Reduce Motion reads %s', async (setting) => {
    const { hook } = await setup(setting);
    expect(runs).toHaveLength(0);
    expect(read(hook.result.current.style.opacity)).toBe(1);
  });

  it('shows nothing, and moves nothing, without a toast', async () => {
    await setup(false, null);
    expect(runs).toHaveLength(0);
  });
});

describe('leaving', () => {
  it('slides up out on the quick curve, then dismisses', async () => {
    const { hook, dismiss } = await setup(false);
    await act(async () => { runs[0].finish(); });
    await act(async () => { hook.result.current.leave(); });
    const exit = runs[1];
    expect(exit.config).toEqual(expect.objectContaining({ toValue: 0, duration: Motion.fast }));
    expect(dismiss).not.toHaveBeenCalled();
    await act(async () => { exit.finish(); });
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('dismisses at once under Reduce Motion', async () => {
    const { hook, dismiss } = await setup(true);
    await act(async () => { hook.result.current.leave(); });
    expect(runs).toHaveLength(0);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('does not dismiss a newer toast that arrived while the old one was leaving', async () => {
    const { hook, dismiss } = await setup(false);
    await act(async () => { runs[0].finish(); });
    await act(async () => { hook.result.current.leave(); });
    const exit = runs[1];
    await hook.rerender({ content: { id: 'take-2' }, reduceMotion: false });
    expect(exit.stopped).toBe(true);
    expect(dismiss).not.toHaveBeenCalled();
    expect(runs[2].config).toEqual(expect.objectContaining({ toValue: 1 }));
  });

  it('lets a second leave replace the first, and dismisses once', async () => {
    const { hook, dismiss } = await setup(false);
    await act(async () => { runs[0].finish(); });
    await act(async () => { hook.result.current.leave(); });
    await act(async () => { hook.result.current.leave(); });
    expect(runs[1].stopped).toBe(true);
    await act(async () => { runs[2].finish(); });
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});

// goodparts-gdq: regressions Copilot found on #1378.
describe('leaving, when the queue or the setting changes under it', () => {
  it('drops a running exit when the toast goes away for a coalesce, so it cannot dismiss the next one', async () => {
    const { hook, dismiss } = await setup(false);
    await act(async () => { runs[0].finish(); });
    await act(async () => { hook.result.current.leave(); });
    const exit = runs[1];
    // A second entry completed: the provider holds the toast back while it coalesces.
    await hook.rerender({ content: null, reduceMotion: false });
    await act(async () => { exit.finish(); });
    expect(dismiss).not.toHaveBeenCalled();
    // The merged toast then enters.
    await hook.rerender({ content: { id: 'take-1+2' }, reduceMotion: false });
    expect(runs.at(-1)?.config).toEqual(expect.objectContaining({ toValue: 1 }));
  });

  it('finishes an exit at once when Reduce Motion turns on during it, rather than keeping the toast', async () => {
    const content = { id: 'take-1' };
    const { hook, dismiss } = await setup(false, content);
    await act(async () => { runs[0].finish(); });
    await act(async () => { hook.result.current.leave(); });
    await hook.rerender({ content, reduceMotion: true });
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('shows a toast that was still entering in full when Reduce Motion turns on', async () => {
    const content = { id: 'take-1' };
    const { hook, dismiss } = await setup(false, content);
    await hook.rerender({ content, reduceMotion: true });
    expect(read(hook.result.current.style.opacity)).toBe(1);
    expect(dismiss).not.toHaveBeenCalled();
  });
});

describe('swiping', () => {
  it('claims a vertical drag and follows the finger up, never down', async () => {
    const { hook } = await setup(true);
    expect(typeof hook.result.current.panHandlers.onMoveShouldSetResponder).toBe('function');
    const pan = panCallbacks(hook.result.current);
    expect(pan.claims(gesture(-20))).toBe(true);
    expect(pan.claims(gesture(-2))).toBe(false);
    await act(async () => { pan.move(gesture(-20)); });
    expect(read(hook.result.current.style.transform[0].translateY)).toBe(-20);
    await act(async () => { pan.move(gesture(30)); });
    expect(read(hook.result.current.style.transform[0].translateY)).toBe(0);
  });

  it('dismisses a swipe carried far enough up', async () => {
    const { hook, dismiss } = await setup(true);
    const pan = panCallbacks(hook.result.current);
    await act(async () => { pan.release(gesture(-HANDOFF_DISMISS_DISTANCE)); });
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('returns a short drag on a timing curve, or at once under Reduce Motion', async () => {
    const moving = await setup(false);
    await act(async () => { runs[0].finish(); });
    const pan = panCallbacks(moving.hook.result.current);
    await act(async () => { pan.move(gesture(-10)); });
    await act(async () => { pan.release(gesture(-10)); });
    expect(runs[1].config).toEqual(expect.objectContaining({ toValue: 0, duration: Motion.fast }));
    expect(moving.dismiss).not.toHaveBeenCalled();

    const still = await setup(true);
    const stillPan = panCallbacks(still.hook.result.current);
    await act(async () => { stillPan.move(gesture(-10)); });
    await act(async () => { stillPan.terminate(); });
    expect(read(still.hook.result.current.style.transform[0].translateY)).toBe(0);
    expect(still.dismiss).not.toHaveBeenCalled();
  });
});

/**
 * PanResponder wraps its config in responder handlers that read native touch history. The
 * config callbacks are what this hook decides, so the test reaches them through a spy instead.
 */
function panCallbacks(_motion: ReturnType<typeof useHandoffMotion>) {
  const config = lastPanConfig;
  if (!config) throw new Error('no pan responder was created');
  return {
    claims: (g: PanResponderGestureState) => config.onMoveShouldSetPanResponder?.(event, g) ?? false,
    move: (g: PanResponderGestureState) => config.onPanResponderMove?.(event, g),
    release: (g: PanResponderGestureState) => config.onPanResponderRelease?.(event, g),
    terminate: () => config.onPanResponderTerminate?.(event, gesture(0)),
  };
}
