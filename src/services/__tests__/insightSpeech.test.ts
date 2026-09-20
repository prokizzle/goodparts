const mockSpeak = jest.fn();
const mockStop = jest.fn();
const mockRemove = jest.fn();
let mockBackground: (state: string) => void;
let mockState = 'active';
jest.mock('expo-speech', () => ({
  maxSpeechInputLength: 8,
  speak: (...args: unknown[]) => mockSpeak(...args),
  stop: () => mockStop(),
}));
// Only AppState is stubbed; everything else stays the real module. This factory runs during
// jest-expo's own setup, long before the test body, and expo-modules-core reads
// `Platform.select` at import time — a bare `{ AppState }` factory leaves `Platform`
// undefined and the suite dies with "Cannot read properties of undefined (reading 'select')"
// before a single test runs.
//
// A Proxy rather than a spread: react-native's index is a table of lazy getters, and
// spreading it forces every one of them (FlatList pulls in VirtualizedList, which pulls
// expo-modules-core back in mid-setup). The Proxy resolves a property only when something
// actually asks for it. `Reflect.get(target, prop)` deliberately omits the receiver so those
// getters keep running against the real module rather than the Proxy.
jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  const appState = {
    get currentState() { return mockState; },
    addEventListener: (_: string, listener: (state: string) => void) => {
      mockBackground = listener; return { remove: mockRemove };
    },
  };
  return new Proxy(actual, {
    get: (target, prop) => (prop === 'AppState' ? appState : Reflect.get(target, prop)),
  });
});
let speech: typeof import('../insightSpeech');
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const allow = () => true;
const onError = jest.fn();
beforeEach(() => {
  jest.clearAllMocks(); mockState = 'active'; mockStop.mockResolvedValue(undefined);
  jest.isolateModules(() => { speech = require('../insightSpeech'); });
});

it('starts only on request, serializes bounded chunks and completes on the final one', async () => {
  expect(speech.spokenInsightId()).toBeNull(); expect(mockSpeak).not.toHaveBeenCalled();
  const listener = jest.fn(); const unsubscribe = speech.subscribeInsightSpeech(listener);
  await speech.playInsightSpeech('a', 'one two three', allow, onError);
  expect(mockSpeak.mock.calls.map(([text]) => text)).toEqual(['one two', 'three']);
  expect(mockSpeak.mock.calls[0][1]).toMatchObject({ useApplicationAudioSession: false });
  expect(mockSpeak.mock.calls[0][1].onDone).toBeUndefined();
  expect(speech.spokenInsightId()).toBe('a');
  mockSpeak.mock.calls[1][1].onDone();
  expect(speech.spokenInsightId()).toBeNull(); expect(mockRemove).toHaveBeenCalled();
  unsubscribe(); const count = listener.mock.calls.length;
  await speech.stopInsightSpeech(); expect(listener).toHaveBeenCalledTimes(count);
});
it('stops only the matching owner and ignores callbacks from a replaced utterance', async () => {
  await speech.playInsightSpeech('a', 'first', allow, onError);
  const old = mockSpeak.mock.calls[0][1];
  await speech.stopInsightSpeech('b'); expect(speech.spokenInsightId()).toBe('a');
  await speech.playInsightSpeech('b', 'second', allow, onError);
  old.onDone(); old.onError(); expect(onError).not.toHaveBeenCalled();
  expect(speech.spokenInsightId()).toBe('b');
  mockSpeak.mock.calls[1][1].onStopped(); expect(speech.spokenInsightId()).toBeNull();
  await speech.stopInsightSpeech(); expect(mockStop).toHaveBeenCalled();
});
it('cancels startup immediately and stops on background without resuming', async () => {
  const start = speech.playInsightSpeech('a', 'first', allow, onError);
  const stop = speech.stopInsightSpeech('a'); await Promise.all([start, stop]);
  expect(mockSpeak).not.toHaveBeenCalled();
  await speech.playInsightSpeech('b', 'second', allow, onError);
  mockBackground('active'); expect(speech.spokenInsightId()).toBe('b');
  mockBackground('inactive'); await flush(); expect(speech.spokenInsightId()).toBeNull();
  mockBackground('active'); expect(mockSpeak).toHaveBeenCalledTimes(1);
});
it('re-checks foreground and recorder state while the native stop is still settling', async () => {
  // The cheap check now happens before the insight is claimed, so this covers the other
  // window: both can flip while the previous utterance's native stop is in flight, and
  // neither flip here goes through stopInsightSpeech, so the generation guard does not fire.
  await speech.playInsightSpeech('a', 'first', allow, onError);
  let release = () => {};
  mockStop.mockReturnValueOnce(new Promise<void>((resolve) => { release = () => resolve(); }));
  const backgrounded = speech.playInsightSpeech('b', 'second', allow, onError);
  mockState = 'background'; release(); await backgrounded; await flush();
  expect(speech.spokenInsightId()).toBeNull();

  mockState = 'active';
  await speech.playInsightSpeech('c', 'third', allow, onError);
  let recording = false;
  mockStop.mockReturnValueOnce(new Promise<void>((resolve) => { release = () => resolve(); }));
  const blocked = speech.playInsightSpeech('d', 'fourth', () => !recording, onError);
  recording = true; release(); await blocked; await flush();
  expect(speech.spokenInsightId()).toBeNull();
  expect(mockSpeak.mock.calls.map(([text]) => text)).toEqual(['first', 'third']);
});
it('rechecks foreground and recorder state before starting, and handles empty text', async () => {
  mockState = 'background'; await speech.playInsightSpeech('a', 'first', allow, onError);
  mockState = 'active'; await speech.playInsightSpeech('a', 'first', () => false, onError);
  await speech.playInsightSpeech('a', '', allow, onError);
  expect(mockSpeak).not.toHaveBeenCalled(); expect(speech.spokenInsightId()).toBeNull();
});
it('clears failed starts, propagates stop failures, and permits retry', async () => {
  mockSpeak.mockImplementationOnce(() => { throw new Error('native failed'); });
  await expect(speech.playInsightSpeech('a', 'first', allow, onError)).rejects.toThrow('native failed');
  expect(speech.spokenInsightId()).toBeNull();
  await speech.playInsightSpeech('b', 'second', allow, onError);
  mockStop.mockRejectedValueOnce(new Error('stop failed'));
  await expect(speech.stopInsightSpeech()).rejects.toThrow('stop failed');
  await speech.playInsightSpeech('c', 'third', allow, onError);
  mockStop.mockRejectedValueOnce(new Error('stop failed'));
  mockSpeak.mock.calls.at(-1)[1].onError(); await flush();
  expect(onError).toHaveBeenCalledTimes(1); expect(speech.spokenInsightId()).toBeNull();
});
it('a failed pending stop cannot resurrect a cancelled start', async () => {
  await speech.playInsightSpeech('a', 'first', allow, onError);
  mockStop.mockRejectedValueOnce(new Error('stop failed'));
  const play = speech.playInsightSpeech('b', 'second', allow, onError);
  const stop = speech.stopInsightSpeech();
  await expect(play).rejects.toThrow('stop failed'); await expect(stop).resolves.toBeUndefined();
  expect(speech.spokenInsightId()).toBeNull();
});
it('handles cleanup and background stop failures without unhandled rejections', async () => {
  await speech.playInsightSpeech('a', 'first', allow, onError);
  mockStop.mockRejectedValue(new Error('stop failed'));
  await expect(speech.playInsightSpeech('b', 'second', allow, onError)).rejects.toThrow('stop failed');
  mockStop.mockResolvedValue(undefined);
  await speech.playInsightSpeech('c', 'third', allow, onError);
  mockStop.mockRejectedValueOnce(new Error('stop failed'));
  mockBackground('background'); await flush();
  expect(speech.spokenInsightId()).toBeNull();
});

it('bounds a stalled native stop so a later retry can release the microphone', async () => {
  jest.useFakeTimers();
  try {
    await speech.playInsightSpeech('a', 'first', allow, onError);
    mockStop.mockReturnValueOnce(new Promise(() => {}));
    const stopped = expect(speech.stopInsightSpeech()).rejects.toThrow('Speech stop timed out');
    await jest.advanceTimersByTimeAsync(4000);
    await stopped;
    await speech.playInsightSpeech('b', 'second', allow, onError);
    expect(speech.spokenInsightId()).toBe('b');
  } finally { jest.useRealTimers(); }
});
