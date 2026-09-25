import * as Sentry from '@sentry/react-native';
import { act, renderHook } from '@testing-library/react-native';

import { FONT_LOAD_TIMEOUT_MS, useFontGate } from '../useFontGate';

jest.mock('@sentry/react-native', () => ({ captureMessage: jest.fn() }));

type Props = { loaded: boolean; error: Error | null };

async function mount(initialProps: Props = { loaded: false, error: null }) {
  return renderHook(({ loaded, error }: Props) => useFontGate(loaded, error), { initialProps });
}

const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

describe('useFontGate', () => {
  it('stays closed while the fonts are loading, then opens when they load', async () => {
    const hook = await mount();
    expect(hook.result.current).toBe(false);

    await hook.rerender({ loaded: true, error: null });

    expect(hook.result.current).toBe(true);
  });

  it('opens on a font error, so the app renders with system fonts', async () => {
    const hook = await mount();
    await hook.rerender({ loaded: false, error: new Error('asset missing') });
    expect(hook.result.current).toBe(true);
  });

  it('opens when the fonts have not settled in time, and reports it once', async () => {
    const hook = await mount();
    await advance(FONT_LOAD_TIMEOUT_MS - 1);
    expect(hook.result.current).toBe(false);

    await advance(1);

    expect(hook.result.current).toBe(true);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith('Fonts did not load in time', {
      level: 'warning',
      fingerprint: ['font-load-timeout'],
      extra: { timeout_ms: FONT_LOAD_TIMEOUT_MS },
    });
  });

  it('does not report a timeout when the fonts settled in the same moment the timer fired', async () => {
    const hook = await mount();
    await advance(FONT_LOAD_TIMEOUT_MS - 1);

    // The fonts' render is queued but its effect cleanup, which would clear the timer, has not
    // run when the timer comes due.
    await act(async () => {
      void hook.rerender({ loaded: true, error: null });
      jest.advanceTimersByTime(1);
    });

    expect(hook.result.current).toBe(true);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('stays open when the fonts arrive after the timeout', async () => {
    const hook = await mount();
    await advance(FONT_LOAD_TIMEOUT_MS);
    await hook.rerender({ loaded: true, error: null });
    expect(hook.result.current).toBe(true);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
  });

  it('never fires the timeout once the fonts have loaded', async () => {
    const hook = await mount();
    await hook.rerender({ loaded: true, error: null });
    await advance(FONT_LOAD_TIMEOUT_MS * 2);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('starts no timer when the fonts were ready at mount', async () => {
    const hook = await mount({ loaded: true, error: null });
    expect(hook.result.current).toBe(true);
    await advance(FONT_LOAD_TIMEOUT_MS * 2);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('clears the timer on unmount', async () => {
    const hook = await mount();
    await hook.unmount();
    await advance(FONT_LOAD_TIMEOUT_MS * 2);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });
});
