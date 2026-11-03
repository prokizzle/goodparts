import { act, renderHook } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { useRecordingFlow } from '../useRecordingFlow';
import {
  adoptLiveRecording,
  startRecording,
  stopRecording,
  type RecordingState,
  type StartRecordingCallbacks,
} from '../../services/recording';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium', Light: 'light' },
  NotificationFeedbackType: { Warning: 'warning' },
}));
jest.mock('../../services/recording', () => ({
  adoptLiveRecording: jest.fn(),
  configureTranscription: jest.fn(),
  startRecording: jest.fn(() => Promise.resolve()),
  stopRecording: jest.fn(() => Promise.resolve(null)),
}));

const adopt = adoptLiveRecording as jest.Mock;
const start = startRecording as jest.Mock;
const stop = stopRecording as jest.Mock;
const options = {
  saveEntry: jest.fn(),
  submitAudioEntry: jest.fn(),
  addPendingTranscription: jest.fn(),
  failPendingTranscription: jest.fn(),
  markOfflineTranscription: jest.fn(),
  markPausedTranscription: jest.fn(),
  resolvePendingTranscription: jest.fn(),
  reloadEntries: jest.fn(),
  currentUid: () => 'u1',
  onTakeSettled: jest.fn(),
};
type Emit = (state: Partial<RecordingState>) => void;

beforeEach(() => { jest.clearAllMocks(); adopt.mockReturnValue(null); });

it('stays idle on mount when no take is live', async () => {
  const { result } = await renderHook(() => useRecordingFlow(options));
  expect(adopt).toHaveBeenCalledTimes(1);
  expect(result.current.isRecording).toBe(false);
});

it('adopts a take that outlived an unmount/remount: sheet state returns and the take reports here (GOO-729)', async () => {
  const first = await renderHook(() => useRecordingFlow(options));
  await act(async () => { await first.result.current.handleMic('prompt-1'); });
  const [startedWith] = start.mock.calls[0] as [Emit];
  await first.unmount(); // App Lock re-locked: RecordingProvider is gone, the take is not

  adopt.mockReturnValue({ isRecording: true, duration: 12 });
  const second = await renderHook(() => useRecordingFlow(options));
  expect(second.result.current.isRecording).toBe(true);
  expect(second.result.current.duration).toBe(12);
  const [adoptedWith, callbacks] = adopt.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
  expect(adoptedWith).not.toBe(startedWith);

  await act(async () => { adoptedWith({ duration: 13 }); });
  expect(second.result.current.duration).toBe(13);
  await act(async () => { callbacks.onApproachingLimit(60); });
  expect(second.result.current.hint).toBeTruthy();
});

// GOO-732: App Lock remounted the provider while a start was still opening the mic. No tap on this
// mount dispatched it, so the flow says it holds one, and RecordingProvider answers its outcome.
it.each([
  ['fails', { error: 'Could not start recording. Please try again.', isRecording: false, isTranscribing: false }],
  ['records', { isRecording: true, isTranscribing: false, duration: 0, error: null }],
  ['is cancelled', { isRecording: false, isTranscribing: false, partialTranscript: '' }],
] as const)('holds a start adopted while the mic opens as pending until it %s', async (_how, settles) => {
  adopt.mockReturnValue({ isRecording: false, duration: 0 });
  const { result } = await renderHook(() => useRecordingFlow(options));
  expect(result.current.adoptedStartPending).toBe(true);

  const [adoptedWith] = adopt.mock.calls[0] as [Emit];
  await act(async () => { adoptedWith(settles); });
  expect(result.current.adoptedStartPending).toBe(false);
});

it('holds no adopted start when it adopts a live take, or nothing', async () => {
  adopt.mockReturnValue({ isRecording: true, duration: 5 });
  const live = await renderHook(() => useRecordingFlow(options));
  expect(live.result.current.adoptedStartPending).toBe(false);

  adopt.mockReturnValue(null);
  const idle = await renderHook(() => useRecordingFlow(options));
  expect(idle.result.current.adoptedStartPending).toBe(false);
});

// goodparts-jss (MOT-11): an Eyes-closed take shows no text, so the 30-minute warning is felt.
it.each([
  ['buzzes a warning', true, 1],
  ['stays silent', false, 0],
] as const)('%s at the 30-minute mark when the take is haptic-only = %s', async (_how, hapticOnly, buzzes) => {
  adopt.mockReturnValue({ isRecording: true, duration: 1740 });
  await renderHook(() => useRecordingFlow({ ...options, isHapticOnly: () => hapticOnly }));
  const [, callbacks] = adopt.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
  await act(async () => { callbacks.onApproachingLimit(60); });
  expect(Haptics.notificationAsync).toHaveBeenCalledTimes(buzzes);
  if (buzzes) expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');
});

it('gives no warning buzz when the provider does not say how the take is shown', async () => {
  adopt.mockReturnValue({ isRecording: true, duration: 1740 });
  await renderHook(() => useRecordingFlow(options));
  const [, callbacks] = adopt.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
  await act(async () => { callbacks.onApproachingLimit(60); });
  expect(Haptics.notificationAsync).not.toHaveBeenCalled();
});

it('swallows a warning buzz the device refuses', async () => {
  (Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('no taptic engine'));
  adopt.mockReturnValue({ isRecording: true, duration: 1740 });
  const { result } = await renderHook(() => useRecordingFlow({ ...options, isHapticOnly: () => true }));
  const [, callbacks] = adopt.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
  await act(async () => { callbacks.onApproachingLimit(60); });
  expect(result.current.hint).toBeTruthy();
});

it('does not buzz a second "recording started" when adopting a live take', async () => {
  adopt.mockReturnValue({ isRecording: true, duration: 3 });
  await renderHook(() => useRecordingFlow(options));
  expect(Haptics.impactAsync).not.toHaveBeenCalled();
});

it('routes a mic tap on an adopted take to stop, never to a start that would replace it unsaved', async () => {
  adopt.mockReturnValue({ isRecording: true, duration: 5 });
  const { result } = await renderHook(() => useRecordingFlow(options));
  await act(async () => { await result.current.handleMic(); });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(start).not.toHaveBeenCalled();
});

it('surfaces the auto-stop hint on the adopting mount', async () => {
  adopt.mockReturnValue({ isRecording: true, duration: 5 });
  const { result } = await renderHook(() => useRecordingFlow(options));
  const [adoptedWith, callbacks] = adopt.mock.calls[0] as [Emit, Required<StartRecordingCallbacks>];
  await act(async () => { adoptedWith({ isRecording: false }); callbacks.onAutoStop(null, 'backgrounded', true); });
  expect(result.current.isRecording).toBe(false);
  expect(result.current.hint).toBeTruthy();
  expect(result.current.error).toBeNull();
});

it('starts a take under its card key and reports that take\'s save outcome under it (GOO-731)', async () => {
  const { result } = await renderHook(() => useRecordingFlow(options));
  await act(async () => { await result.current.handleMic('prompt-1', null, 's1'); });
  expect(start).toHaveBeenCalledWith(expect.any(Function), expect.any(Object), 'prompt-1', null, 's1', null);
  const callbacks = start.mock.calls[0][1] as Required<StartRecordingCallbacks>;
  callbacks.onSaveSettled('s1', false);
  expect(options.onTakeSettled).toHaveBeenCalledWith('s1', false);
});

it('keeps a failed auto-stopped save\'s error rather than hinting that it is saving (GOO-731)', async () => {
  adopt.mockReturnValue({ isRecording: true, duration: 5 });
  const { result } = await renderHook(() => useRecordingFlow(options));
  const [adoptedWith, callbacks] = adopt.mock.calls[0] as [Emit, Required<StartRecordingCallbacks>];
  await act(async () => {
    adoptedWith({ isRecording: false, error: 'Could not save your recording. Try again.' });
    callbacks.onAutoStop(null, 'capped', false);
  });
  expect(result.current.error).toBe('Could not save your recording. Try again.');
  expect(result.current.hint).toBeNull();
});

// GOO-753: on iOS, App Lock's 'inactive' both locks the app and auto-stops the take, so the lock
// screen never holds it, and its save settles into the provider App Lock has just unmounted.
describe('a save that fails after its provider has unmounted', () => {
  const SAVE_FAILED = 'Could not save your recording. Try again.';
  const withSettled = () => ({ ...options, onTakeSettled: jest.fn() });

  /** A take started on one mount, which then unmounts; returns how that take reports. */
  async function startThenUnmount(first: ReturnType<typeof withSettled>) {
    const mount = await renderHook(() => useRecordingFlow(first));
    await act(async () => { await mount.result.current.handleMic('prompt-1', null, 's1'); });
    const [emit, callbacks] = start.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
    await mount.unmount();
    return { emit, callbacks };
  }

  it('shows the failure on the next mount, and reports it there once', async () => {
    const first = withSettled();
    const { emit, callbacks } = await startThenUnmount(first);
    emit({ isRecording: false, isTranscribing: false });
    emit({ error: SAVE_FAILED, isRecording: false, isTranscribing: false });
    callbacks.onSaveSettled('s1', false);
    expect(first.onTakeSettled).not.toHaveBeenCalled();

    const second = withSettled();
    const remount = await renderHook(() => useRecordingFlow(second));
    expect(remount.result.current.error).toBe(SAVE_FAILED);
    expect(second.onTakeSettled).toHaveBeenCalledTimes(1);
    expect(second.onTakeSettled).toHaveBeenCalledWith('s1', false);

    const third = withSettled();
    const again = await renderHook(() => useRecordingFlow(third));
    expect(again.result.current.error).toBeNull();
    expect(third.onTakeSettled).not.toHaveBeenCalled();
  });

  it('carries nothing over for a save that succeeded, or failed with nothing on screen', async () => {
    const saved = await startThenUnmount(withSettled());
    saved.callbacks.onSaveSettled('s1', true);
    // A superseded take's stop emits no error, and shows none.
    const silent = await startThenUnmount(withSettled());
    silent.callbacks.onSaveSettled('s1', false);

    const next = withSettled();
    const remount = await renderHook(() => useRecordingFlow(next));
    expect(remount.result.current.error).toBeNull();
    expect(next.onTakeSettled).not.toHaveBeenCalled();
  });

  it('carries nothing over for a failure its own mount already showed', async () => {
    const first = withSettled();
    const mount = await renderHook(() => useRecordingFlow(first));
    await act(async () => { await mount.result.current.handleMic('prompt-1', null, 's1'); });
    const [emit, callbacks] = start.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
    await act(async () => {
      emit({ error: SAVE_FAILED, isRecording: false });
      callbacks.onSaveSettled('s1', false);
    });
    expect(first.onTakeSettled).toHaveBeenCalledWith('s1', false);
    await mount.unmount();

    const next = withSettled();
    const remount = await renderHook(() => useRecordingFlow(next));
    expect(remount.result.current.error).toBeNull();
    expect(next.onTakeSettled).not.toHaveBeenCalled();
  });

  it('forgets an error a new take cleared before its provider unmounted', async () => {
    const first = withSettled();
    const mount = await renderHook(() => useRecordingFlow(first));
    await act(async () => { await mount.result.current.handleMic('prompt-1', null, 's1'); });
    const [emit] = start.mock.calls.at(-1) as [Emit];
    await act(async () => { emit({ error: SAVE_FAILED, isRecording: false }); });
    // The next tap clears the status the last take left, then starts.
    await act(async () => { await mount.result.current.handleMic('prompt-2', null, 's2'); });
    const [, callbacks] = start.mock.calls.at(-1) as [Emit, Required<StartRecordingCallbacks>];
    await mount.unmount();
    callbacks.onSaveSettled('s2', false);

    const next = withSettled();
    const remount = await renderHook(() => useRecordingFlow(next));
    expect(remount.result.current.error).toBeNull();
    expect(next.onTakeSettled).not.toHaveBeenCalled();
  });
});

// GOO-786: a letter's addressee is stashed at start like the subject, and handed from the drain's
// callbacks to the provider's saves. useRecordingFlow is coverage-excluded, so the wiring is pinned here.
describe('unsent-letter addressee wiring', () => {
  const addressee = { kind: 'to_person' as const, personName: 'Sam' };

  it('passes the addressee to startRecording, and null when the tap has none', async () => {
    const { result } = await renderHook(() => useRecordingFlow(options));
    await act(async () => { await result.current.handleMic('prompt-1', null, 's1', addressee); });
    expect(start).toHaveBeenLastCalledWith(expect.any(Function), expect.any(Object), 'prompt-1', null, 's1', addressee);
  });

  it('hands the drain\'s addressee to saveEntry and submitAudioEntry, and null for a plain take', async () => {
    const { configureTranscription } = jest.requireMock('../../services/recording') as { configureTranscription: jest.Mock };
    await renderHook(() => useRecordingFlow(options));
    const callbacks = configureTranscription.mock.calls.at(-1)[0];
    await act(async () => {
      await callbacks.onTranscribed('text', 10, null, 'j1', 'k1', null, 'u1', addressee);
      await callbacks.onTranscribed('text', 10, null, 'j2', 'k2', null, 'u1', null, 'anon');
      await callbacks.onTranscribed('text', 10, null, 'j5', 'k5', null, 'u1', null, undefined, 'device_whisper');
      await callbacks.onAudioUploaded('u1/a.wav', 600, null, 'j3', null, 'u1', addressee);
      await callbacks.onAudioUploaded('u1/b.wav', 600, null, 'j4', null, 'u1');
    });
    expect(options.saveEntry).toHaveBeenNthCalledWith(1, 'text', 10, null, 'j1', 'k1', null, 'u1', addressee, undefined, null);
    // A merged take's anonymous owner rides along, so the save's grant check admits it (GOO-918).
    expect(options.saveEntry).toHaveBeenNthCalledWith(2, 'text', 10, null, 'j2', 'k2', null, 'u1', null, 'anon', null);
    // How the phone transcribed it rides along too, reported once the entry exists (GOO-596).
    expect(options.saveEntry).toHaveBeenNthCalledWith(3, 'text', 10, null, 'j5', 'k5', null, 'u1', null, undefined, 'device_whisper');
    expect(options.submitAudioEntry).toHaveBeenNthCalledWith(1, 'u1/a.wav', 600, null, 'j3', null, 'u1', addressee);
    expect(options.submitAudioEntry).toHaveBeenNthCalledWith(2, 'u1/b.wav', 600, null, 'j4', null, 'u1', null);
  });
});

// GOO-910: the pending card names the subject its take is about, so home retires the day's part or
// person card the moment the take starts rather than when its entry lands.
it('puts the take\'s subject on its pending card, and none when it is about nothing', async () => {
  const { configureTranscription } = jest.requireMock('../../services/recording') as { configureTranscription: jest.Mock };
  await renderHook(() => useRecordingFlow(options));
  const { onPending } = configureTranscription.mock.calls.at(-1)[0];

  onPending('j1', 3, null, 10, 'transcribing', { kind: 'mention', id: 'm1' });
  onPending('j2', 4, 's1', 11);
  onPending('j3', 5, null, 12, 'consent', null);

  expect(options.addPendingTranscription).toHaveBeenNthCalledWith(1, {
    jobId: 'j1', durationSec: 3, promptId: null, createdAt: 10, status: 'transcribing', subject: { kind: 'mention', id: 'm1' },
  });
  expect(options.addPendingTranscription).toHaveBeenNthCalledWith(2, { jobId: 'j2', durationSec: 4, promptId: 's1', createdAt: 11, status: 'transcribing' });
  expect(options.addPendingTranscription).toHaveBeenNthCalledWith(3, { jobId: 'j3', durationSec: 5, promptId: null, createdAt: 12, status: 'consent' });
});
