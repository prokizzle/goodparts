import { act, renderHook } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import { useLockScreenTake } from '../useLockScreenTake';
import {
  adoptLiveRecording,
  stopRecording,
  type RecordingState,
  type StartRecordingCallbacks,
} from '../../services/recording';
import { addAppBreadcrumb } from '../../services/sentry';
import { LOCK_SCREEN_SAVE_FAILED_MESSAGE } from '../../components/recording/lockScreenTake';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../services/recording', () => ({
  adoptLiveRecording: jest.fn(),
  stopRecording: jest.fn(() => Promise.resolve(null)),
}));

const adopt = adoptLiveRecording as jest.Mock;
const stop = stopRecording as jest.Mock;
const breadcrumb = addAppBreadcrumb as jest.Mock;

/** The handler and callbacks the lock screen handed the take when it took it over. */
function adopted(): { emit: (s: Partial<RecordingState>) => void; callbacks: StartRecordingCallbacks } {
  const [emit, callbacks] = adopt.mock.calls[0] as [(s: Partial<RecordingState>) => void, StartRecordingCallbacks];
  return { emit, callbacks };
}

async function mount(onSavingChange = jest.fn()) {
  const hook = await renderHook(() => useLockScreenTake(onSavingChange));
  return { hook, onSavingChange };
}

beforeEach(() => {
  jest.clearAllMocks();
  adopt.mockReturnValue(null);
  stop.mockImplementation(() => Promise.resolve(null));
});

describe('useLockScreenTake', () => {
  it('shows nothing when no take is running behind the lock', async () => {
    const { hook } = await mount();
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(hook.result.current.take.phase).toBe('idle');
    expect(breadcrumb).not.toHaveBeenCalled();
  });

  it('takes over a live take once, with callbacks for its limit, auto-stop and save', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 42 });
    const { hook } = await mount();
    expect(hook.result.current.take).toEqual({ phase: 'live', duration: 42, message: null });
    const { callbacks } = adopted();
    expect(callbacks.onApproachingLimit).toEqual(expect.any(Function));
    expect(callbacks.onAutoStop).toEqual(expect.any(Function));
    expect(callbacks.onSaveSettled).toEqual(expect.any(Function));
    expect(breadcrumb).toHaveBeenCalledWith('recording', 'Live take found behind App Lock', { starting: false });
    await hook.rerender({});
    // Adopting again would race the provider's own adoption on unlock (GOO-729).
    expect(adopt).toHaveBeenCalledTimes(1);
  });

  it('follows a take whose mic was still opening until it commits and ticks', async () => {
    adopt.mockReturnValue({ isRecording: false, duration: 0 });
    const { hook } = await mount();
    expect(hook.result.current.take.phase).toBe('starting');
    expect(breadcrumb).toHaveBeenCalledWith('recording', 'Live take found behind App Lock', { starting: true });
    const { emit } = adopted();
    await act(() => emit({ isRecording: true, duration: 0 }));
    await act(() => emit({ duration: 1 }));
    expect(hook.result.current.take).toEqual({ phase: 'live', duration: 1, message: null });
  });

  it('stops and saves a live take, reporting the save while it runs', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 42 });
    const { hook, onSavingChange } = await mount();
    expect(onSavingChange).toHaveBeenLastCalledWith(false);
    await act(() => hook.result.current.stop());
    expect(stop).toHaveBeenCalledWith(adopted().emit);
    expect(breadcrumb).toHaveBeenCalledWith('recording', 'Recording stopped from the App Lock screen');
    expect(hook.result.current.take.phase).toBe('saving');
    expect(onSavingChange).toHaveBeenLastCalledWith(true);
    await act(() => adopted().callbacks.onSaveSettled?.(null, true));
    expect(hook.result.current.take.phase).toBe('saved');
    expect(onSavingChange).toHaveBeenLastCalledWith(false);
  });

  it('shows the error a failed save reported', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 42 });
    const { hook } = await mount();
    const { emit, callbacks } = adopted();
    await act(() => hook.result.current.stop());
    await act(() => emit({ isRecording: false, isTranscribing: false }));
    await act(() => emit({ error: 'Could not save your recording. Try again.' }));
    await act(() => callbacks.onSaveSettled?.(null, false));
    expect(hook.result.current.take).toEqual({
      phase: 'failed', duration: 42, message: 'Could not save your recording. Try again.',
    });
  });

  it('reports a stop that throws as a failed save', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 42 });
    const error = new Error('native stop blew up');
    stop.mockImplementation(() => Promise.reject(error));
    const { hook } = await mount();
    await act(() => hook.result.current.stop());
    expect(Sentry.captureException).toHaveBeenCalledWith(error, { tags: { flow: 'lockScreenStop' } });
    expect(hook.result.current.take).toEqual({ phase: 'failed', duration: 42, message: LOCK_SCREEN_SAVE_FAILED_MESSAGE });
  });

  it('shows the limit warning and why a take stopped on its own', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 1500 });
    const { hook } = await mount();
    const { emit, callbacks } = adopted();
    await act(() => callbacks.onApproachingLimit?.(300));
    expect(hook.result.current.take.message).toBe('Heads up: about 5 min until the 30 minute limit.');
    await act(() => emit({ isRecording: false, isTranscribing: false }));
    await act(() => callbacks.onSaveSettled?.(null, true));
    await act(() => callbacks.onAutoStop?.(null, 'capped', true));
    expect(hook.result.current.take).toEqual({
      phase: 'saved', duration: 1500, message: 'Recording stopped at the 30 minute limit.',
    });
  });

  it('cancels a take whose mic is still opening', async () => {
    adopt.mockReturnValue({ isRecording: false, duration: 0 });
    const { hook } = await mount();
    await act(() => hook.result.current.stop());
    expect(hook.result.current.take.phase).toBe('cancelling');
    await act(() => adopted().emit({ isRecording: false }));
    expect(hook.result.current.take.phase).toBe('idle');
  });

  it('leaves a live take running and untouched when the lock screen unmounts on unlock', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 42 });
    const { hook } = await mount();
    await hook.unmount();
    // The provider adopts it next; any write here would land after that adoption.
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
  });

  it('never takes the take back after it unmounts, even when its stop settles later', async () => {
    adopt.mockReturnValue({ isRecording: true, duration: 42 });
    let settle!: () => void;
    stop.mockImplementation(() => new Promise<null>((resolve) => { settle = () => resolve(null); }));
    const { hook, onSavingChange } = await mount();
    await act(() => hook.result.current.stop());
    await hook.unmount();
    // Unlock mid-save: the parent must not keep Unlock disabled for a row that is gone.
    expect(onSavingChange).toHaveBeenLastCalledWith(false);
    await act(async () => settle());
    expect(adopt).toHaveBeenCalledTimes(1);
  });
});
