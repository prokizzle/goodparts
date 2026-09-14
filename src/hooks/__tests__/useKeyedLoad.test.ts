import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useKeyedLoad, viewKeyedLoad } from '../useKeyedLoad';

describe('viewKeyedLoad', () => {
  it('is loading without a key, a result, or for a stale key/attempt', () => {
    const ready = { key: 'a', attempt: 0, status: 'ready' as const, value: 1 };
    expect(viewKeyedLoad(ready, undefined, 0)).toEqual({ status: 'loading' });
    expect(viewKeyedLoad(null, 'a', 0)).toEqual({ status: 'loading' });
    expect(viewKeyedLoad(ready, 'b', 0)).toEqual({ status: 'loading' });
    expect(viewKeyedLoad(ready, 'a', 1)).toEqual({ status: 'loading' });
  });

  it('reports ready and error for the current key and attempt', () => {
    expect(viewKeyedLoad({ key: 'a', attempt: 2, status: 'ready', value: 'x' }, 'a', 2)).toEqual({ status: 'ready', value: 'x' });
    expect(viewKeyedLoad({ key: 'a', attempt: 2, status: 'error' }, 'a', 2)).toEqual({ status: 'error' });
  });
});

describe('useKeyedLoad', () => {
  it('loads for the key and exposes the value', async () => {
    const load = jest.fn().mockResolvedValue(['row']);
    const { result } = await renderHook(() => useKeyedLoad('a', load));
    await waitFor(() => expect(result.current.view).toEqual({ status: 'ready', value: ['row'] }));
    expect(load).toHaveBeenCalledWith('a');
  });

  it('keeps a failure distinct from an empty answer, and retry reloads', async () => {
    const load = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
    const { result } = await renderHook(() => useKeyedLoad('a', load));
    await waitFor(() => expect(result.current.view).toEqual({ status: 'error' }));

    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.view).toEqual({ status: 'ready', value: [] }));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not load while disabled or without a key', async () => {
    const load = jest.fn().mockResolvedValue(1);
    const disabled = await renderHook(() => useKeyedLoad('a', load, false));
    const keyless = await renderHook(() => useKeyedLoad(undefined, load));
    expect(load).not.toHaveBeenCalled();
    expect(disabled.result.current.view).toEqual({ status: 'loading' });
    expect(keyless.result.current.view).toEqual({ status: 'loading' });
  });

  it('does not re-show the previous result when enabled toggles off and back on', async () => {
    let finishSecond: (v: string) => void = () => {};
    const load = jest
      .fn()
      .mockResolvedValueOnce('first')
      .mockImplementationOnce(() => new Promise<string>((r) => { finishSecond = r; }));
    const { result, rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useKeyedLoad('a', load, enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(result.current.view).toEqual({ status: 'ready', value: 'first' }));

    await rerender({ enabled: false });
    expect(result.current.view).toEqual({ status: 'loading' });
    await rerender({ enabled: true });
    expect(result.current.view).toEqual({ status: 'loading' });
    expect(load).toHaveBeenCalledTimes(2);

    await act(async () => finishSecond('second'));
    expect(result.current.view).toEqual({ status: 'ready', value: 'second' });
  });

  it('ignores an answer that settles after the key changed', async () => {
    let resolveFirst: (v: string) => void = () => {};
    const load = jest.fn((key: string) =>
      key === 'a' ? new Promise<string>((r) => { resolveFirst = r; }) : Promise.resolve('b-value'),
    );
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useKeyedLoad(id, load), {
      initialProps: { id: 'a' },
    });
    await rerender({ id: 'b' });
    await waitFor(() => expect(result.current.view).toEqual({ status: 'ready', value: 'b-value' }));
    await act(async () => resolveFirst('a-value'));
    expect(result.current.view).toEqual({ status: 'ready', value: 'b-value' });
  });

  it('ignores a failure that settles after unmount', async () => {
    let rejectLoad: (e: Error) => void = () => {};
    const load = jest.fn(() => new Promise<string>((_, reject) => { rejectLoad = reject; }));
    const { unmount } = await renderHook(() => useKeyedLoad('a', load));
    await unmount();
    await act(async () => rejectLoad(new Error('late')));
    expect(load).toHaveBeenCalledTimes(1);
  });
});
