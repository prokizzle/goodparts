import { act, renderHook } from '@testing-library/react-native';
import { SCREEN_ENTER_FALLBACK_MS, useScreenEntered } from '../useScreenEntered';

type Listener = (e: { data?: { closing?: boolean } }) => void;
let listener: Listener | null = null;
const unsubscribe = jest.fn();
let mockParent: { addListener: jest.Mock } | undefined;

jest.mock('expo-router', () => ({
  useNavigation: () => ({ getParent: () => mockParent }),
}));

beforeEach(() => {
  jest.useFakeTimers();
  listener = null;
  unsubscribe.mockClear();
  mockParent = {
    addListener: jest.fn((_event: string, cb: Listener) => {
      listener = cb;
      return unsubscribe;
    }),
  };
});

afterEach(() => jest.useRealTimers());

describe('useScreenEntered (goodparts-5gj)', () => {
  it('turns true when the stack push ends, and stops listening', async () => {
    const { result } = await renderHook(() => useScreenEntered());
    expect(result.current).toBe(false);
    expect(mockParent?.addListener).toHaveBeenCalledWith('transitionEnd', expect.any(Function));
    await act(async () => listener?.({ data: { closing: false } }));
    expect(result.current).toBe(true);
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('ignores the end of a closing transition', async () => {
    const { result } = await renderHook(() => useScreenEntered());
    await act(async () => listener?.({ data: { closing: true } }));
    expect(result.current).toBe(false);
  });

  it('counts an event without data as an opening', async () => {
    const { result } = await renderHook(() => useScreenEntered());
    await act(async () => listener?.({}));
    expect(result.current).toBe(true);
  });

  it('enters after the fallback when no push ends', async () => {
    const { result } = await renderHook(() => useScreenEntered());
    await act(async () => jest.advanceTimersByTime(SCREEN_ENTER_FALLBACK_MS - 1));
    expect(result.current).toBe(false);
    await act(async () => jest.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('falls back to the timer when there is no parent stack', async () => {
    mockParent = undefined;
    const { result } = await renderHook(() => useScreenEntered());
    await act(async () => jest.advanceTimersByTime(SCREEN_ENTER_FALLBACK_MS));
    expect(result.current).toBe(true);
  });
});
