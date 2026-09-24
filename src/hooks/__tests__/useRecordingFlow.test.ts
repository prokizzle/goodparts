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
  ImpactFeedbackStyle: { Medium: 'medium', Light: 'light' },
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
  resolvePendingTranscription: jest.fn(),
  reloadEntries: jest.fn(),
  currentUid: () => 'u1',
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
  await act(async () => { adoptedWith({ isRecording: false }); callbacks.onAutoStop(null, 'backgrounded'); });
  expect(result.current.isRecording).toBe(false);
  expect(result.current.hint).toBeTruthy();
  expect(result.current.error).toBeNull();
});
