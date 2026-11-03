const mockSpeechSpeak = jest.fn(), mockSpeechStop = jest.fn();
jest.mock('expo-speech', () => ({ maxSpeechInputLength: 4000, speak: (...a: unknown[]) => mockSpeechSpeak(...a), stop: () => mockSpeechStop(), getAvailableVoicesAsync: async () => [] }));
import type { RecordingState, TranscriptionCallbacks } from '../recording';

const mockInit = jest.fn(), mockStart = jest.fn(), mockStop = jest.fn(), mockRemove = jest.fn();
const mockPermission = jest.fn(), mockAudioMode = jest.fn(), mockPrepare = jest.fn();
const mockWrite = jest.fn(), mockClose = jest.fn(), mockCreate = jest.fn(), mockMkdir = jest.fn();
const mockSetItem = jest.fn(), mockGetItem = jest.fn(), mockDelete = jest.fn(), mockInfo = jest.fn(), mockList = jest.fn();
const mockCapture = jest.fn(), mockMessage = jest.fn(), mockBreadcrumb = jest.fn();
const mockActivate = jest.fn(), mockDeactivate = jest.fn(), mockFocusRequest = jest.fn(), mockFocusRemove = jest.fn();
const mockRelease = jest.fn(), mockWhisperPrepare = jest.fn(), mockConsentSubscribe = jest.fn();
let mockOs = 'ios';
let mockPcm: (data: string) => void;
let mockFocus: (event: string) => void;
// Every AppState listener hears a change, as on device: the drain in pcmCapture listens alongside the take's.
const mockAppListeners = new Set<(state: string) => void>();
let mockCurrentState = 'active';
const mockAppState = (state: string) => { mockCurrentState = state; for (const listener of [...mockAppListeners]) listener(state); };
const mockAppRemove = jest.fn();
let mockEngine = 'cloudAssemblyAI';
let mockEyesClosedRecordingEnabled = false;
let mockDisplayInteractive = true;
jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  return Object.create(native, {
    Platform: { value: Object.create(native.Platform, { OS: { get: () => mockOs } }) },
    AppState: { value: {
      get currentState() { return mockCurrentState; },
      addEventListener: (_: string, listener: (s: string) => void) => {
        mockAppListeners.add(listener);
        return { remove: () => { mockAppListeners.delete(listener); mockAppRemove(); } };
      },
    } },
  });
});
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({ init: (...a: unknown[]) => mockInit(...a), start: () => mockStart(), stop: () => mockStop(), on: (_: string, cb: (data: string) => void) => { mockPcm = cb; return { remove: mockRemove }; } }));
jest.mock('expo-audio', () => ({
  AudioModule: {
    getRecordingPermissionsAsync: () => Promise.resolve({ granted: false, canAskAgain: true }),
    requestRecordingPermissionsAsync: () => mockPermission(),
  },
  setAudioModeAsync: (...a: unknown[]) => mockAudioMode(...a),
}));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: (...a: unknown[]) => mockActivate(...a), deactivateKeepAwake: (...a: unknown[]) => mockDeactivate(...a) }));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/', deleteAsync: (...a: unknown[]) => mockDelete(...a), getInfoAsync: (...a: unknown[]) => mockInfo(...a), readDirectoryAsync: () => mockList(), makeDirectoryAsync: (...a: unknown[]) => mockMkdir(...a) }));
jest.mock('expo-file-system', () => ({ File: function File() { return { create: (...a: unknown[]) => mockCreate(...a), open: () => require('../../../test-support/fileHandle58').fileHandle58((bytes: Uint8Array) => mockWrite(bytes), () => mockClose()) }; }, FileMode: { Truncate: 1 } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: (...a: unknown[]) => mockGetItem(...a), setItem: (...a: unknown[]) => mockSetItem(...a) }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ isConnected: true }) }));
jest.mock('@sentry/react-native', () => ({ captureException: (...a: unknown[]) => mockCapture(...a), captureMessage: (...a: unknown[]) => mockMessage(...a), addBreadcrumb: jest.fn() }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: (...a: unknown[]) => mockBreadcrumb(...a) }));
jest.mock('../audioFocus', () => ({ requestRecordingFocus: () => mockFocusRequest(), abandonRecordingFocus: jest.fn(), isDisplayInteractive: () => mockDisplayInteractive, subscribeAudioFocusChange: (cb: (event: string) => void) => { mockFocus = cb; return mockFocusRemove; } }));
jest.mock('../whisperModel', () => ({ isWhisperModelDownloaded: jest.fn(), createWhisperTranscriber: () => ({ prepare: (...a: unknown[]) => mockWhisperPrepare(...a), release: () => mockRelease() }) }));
jest.mock('../../supabase/journal', () => ({}));
jest.mock('../transcriptionPreference', () => ({ hasCloudConsentForTake: async () => false, onTranscriptionPreferenceLanded: (...a: unknown[]) => mockConsentSubscribe(...a) }));
jest.mock('../transcription/registry', () => ({ activeTranscriberId: () => mockEngine }));
jest.mock('../transcription/cloudAssemblyAI', () => ({ cloudAssemblyAITranscriber: { id: 'cloudAssemblyAI', prepare: (...a: unknown[]) => mockPrepare(...a), release: () => mockRelease() } }));
jest.mock('../eyesClosedMode', () => ({ isEyesClosedRecordingEnabled: () => mockEyesClosedRecordingEnabled }));

let rec: typeof import('../recording');
let speech: typeof import('../insightSpeech');
let runtime: typeof import('../transcriptionQueueRuntime')['queueRuntime'];
let states: Partial<RecordingState>[];
let cb: jest.Mocked<TranscriptionCallbacks>;
let uid: string | null;
let dev: boolean;
const notify = (s: Partial<RecordingState>) => { states.push(s); };
const flush = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
async function stop() { const p = rec.stopRecording(notify); await jest.advanceTimersByTimeAsync(500); return p; }

beforeEach(() => {
  jest.useFakeTimers(); jest.resetAllMocks();
  dev = __DEV__;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockStart.mockImplementation(() => { mockPcm(''); mockPcm('AAE='); });
  mockOs = 'ios'; mockEngine = 'cloudAssemblyAI'; uid = 'u1'; states = [];
  mockEyesClosedRecordingEnabled = false;
  mockDisplayInteractive = true;
  mockAppListeners.clear(); mockCurrentState = 'active';
  mockSpeechStop.mockResolvedValue(undefined);
  mockPermission.mockResolvedValue({ granted: true });
  for (const m of [mockInit, mockStop, mockAudioMode, mockPrepare, mockMkdir, mockSetItem, mockDelete, mockActivate, mockDeactivate, mockWhisperPrepare]) m.mockResolvedValue(undefined);
  mockInfo.mockResolvedValue({ exists: true, size: 100 }); mockList.mockResolvedValue([]); mockGetItem.mockResolvedValue(null);
  mockFocusRequest.mockReturnValue('unavailable'); mockConsentSubscribe.mockReturnValue(jest.fn());
  jest.isolateModules(() => { rec = require('../recording'); speech = require('../insightSpeech'); runtime = require('../transcriptionQueueRuntime').queueRuntime; });
  cb = { currentUid: jest.fn(() => uid), onPending: jest.fn(), onFailed: jest.fn(), onOffline: jest.fn(), onPaused: jest.fn(), onAlreadySubmitted: jest.fn(), onTranscribed: jest.fn(), onAudioUploaded: jest.fn() };
  rec.configureTranscription(cb);
});
afterEach(() => { Object.defineProperty(global, '__DEV__', { value: dev, configurable: true }); jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

// expo-file-system 58 made FileHandle.writeBytes async; a write still in flight when the handle
// closes rejects and the WAV loses its chunks (goodparts-7bq, GOODPARTS-ANDROID-14). The handle
// mock accepts bytes only while open, so this fails if any chunk is written without the sync call.
/**
 * The PCM written into every WAV file so far, headers parsed off (goodparts-bs5): what the takes
 * hold, however the writer batched its calls. Each file is a 44-byte header, whose bytes 40-43 hold
 * the data length, then that many PCM bytes.
 */
function writtenPcm(): number[] {
  const all = mockWrite.mock.calls.flatMap(([bytes]) => Array.from(bytes as Uint8Array));
  const pcm: number[] = [];
  for (let pos = 0; pos + 44 <= all.length; ) {
    const length = all[pos + 40] | (all[pos + 41] << 8) | (all[pos + 42] << 16) | (all[pos + 43] << 24);
    pcm.push(...all.slice(pos + 44, pos + 44 + length));
    pos += 44 + length;
  }
  return pcm;
}
/** Whether these bytes appear, in order and together, in the PCM written so far. */
function wrotePcm(bytes: ArrayLike<number>): boolean {
  const pcm = writtenPcm();
  const needle = Array.from(bytes);
  return pcm.some((_, i) => needle.every((b, j) => pcm[i + j] === b));
}
it('writes every WAV chunk before the handle closes', async () => {
  await rec.startRecording(notify);
  mockPcm('AAECAw=='); mockPcm('BAUGBw=='); await jest.advanceTimersByTimeAsync(2000);
  await stop();
  // The start mock emits [0, 1] itself (beforeEach), so every take begins with it.
  expect(writtenPcm()).toEqual([0, 1, 0, 1, 2, 3, 4, 5, 6, 7]);
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('records PCM and duration, closes the WAV, and preserves start-time attribution', async () => {
  await rec.startRecording(notify, {}, 'prompt', { kind: 'part', id: 'part' });
  mockPcm('AAECAw=='); await jest.advanceTimersByTimeAsync(2000);
  uid = 'u2'; await stop();
  // The start mock emits [0, 1] itself (beforeEach), so every take begins with it.
  expect(writtenPcm()).toEqual([0, 1, 0, 1, 2, 3]);
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(runtime.persistedJobs[0]).toMatchObject({ uid: 'u1', durationSec: 2, promptId: 'prompt', subject: { kind: 'part', id: 'part' } });
  expect(mockAudioMode).toHaveBeenLastCalledWith({ allowsRecording: false, playsInSilentMode: true });
  expect(mockAppRemove).toHaveBeenCalled(); expect(mockFocusRemove).toHaveBeenCalled();
});
// GOO-786: a letter's addressee is captured at start and persisted on the job; a plain take's job
// carries no addressee key at all, exactly as before letters existed.
it('persists a letter take\'s start-time addressee, and no addressee key on a plain take', async () => {
  await rec.startRecording(notify, {}, null, null, null, { kind: 'to_person', personName: 'Sam' });
  mockPcm('AAECAw=='); await jest.advanceTimersByTimeAsync(1000);
  await stop();
  expect(runtime.persistedJobs[0]).toMatchObject({ addressee: { kind: 'to_person', personName: 'Sam' } });
  await rec.startRecording(notify);
  mockPcm('AAECAw=='); await jest.advanceTimersByTimeAsync(1000);
  await stop();
  expect(runtime.persistedJobs[1]).not.toHaveProperty('addressee');
});
it('keeps the final Android buffer while stopping and ignores events after removal', async () => {
  mockOs = 'android'; await rec.startRecording(notify);
  mockStop.mockImplementation(async () => { mockPcm('AAE='); });
  await stop(); mockPcm('AgM=');
  // The start mock emits [0, 1] itself (beforeEach), so every take begins with it.
  // The final Android buffer ([0, 1] again) is kept; the event after removal ([2, 3]) is not.
  expect(writtenPcm()).toEqual([0, 1, 0, 1]);
  expect(mockRemove).toHaveBeenCalled();
});
it('uses the live owner only when no session existed at start', async () => {
  uid = null; await rec.startRecording(notify); mockPcm('AAE='); uid = 'u1'; await stop();
  expect(runtime.persistedJobs[0].uid).toBe('u1');
});
it('removes an unpersisted WAV and reports a failed save', async () => {
  await rec.startRecording(notify); mockPcm('AAE='); mockSetItem.mockRejectedValue(new Error('full')); await stop();
  expect(states.at(-1)?.error).toBe('Could not save your recording. Try again.'); expect(mockDelete).toHaveBeenCalled();
});
it.each([new Error('write'), null, 'write'])('closes the file after a write failure: %s', async error => {
  await rec.startRecording(notify); mockPcm('AAE='); mockWrite.mockImplementation(() => { throw error; });
  if (error === null) Object.defineProperty(global, '__DEV__', { value: false, configurable: true });
  // Save copy, never the raw exception or 'Transcription failed': nothing was transcribed (GOO-754).
  await stop(); expect(mockClose).toHaveBeenCalled(); expect(states.at(-1)?.error).toBe('Could not save your recording. Try again.');
});
it.each(['permission', 'prepare', 'mode', 'init', 'start'])('clears a failed start and permits retry: %s', async phase => {
  const source = { permission: mockPermission, prepare: mockPrepare, mode: mockAudioMode, init: mockInit, start: mockStart }[phase]!;
  if (phase === 'start') source.mockImplementationOnce(() => { throw new Error('start'); });
  else source.mockRejectedValueOnce(new Error(phase));
  await rec.startRecording(notify); await flush();
  expect(states.at(-1)).toMatchObject({ isRecording: false, error: expect.any(String) });
  await rec.startRecording(notify); expect(mockStart).toHaveBeenCalled(); await stop();
});
it('does not start a denied microphone', async () => {
  mockPermission.mockResolvedValue({ granted: false }); await rec.startRecording(notify);
  expect(states.at(-1)?.error).toBe('Microphone permission denied'); expect(mockInit).not.toHaveBeenCalled();
});
it('bounds a hung permission request and unlocks the next attempt', async () => {
  mockPermission.mockReturnValueOnce(new Promise(() => {})); const p = rec.startRecording(notify);
  await jest.advanceTimersByTimeAsync(60000); await p;
  expect(states.at(-1)?.error).toContain('Could not request microphone');
  await rec.startRecording(notify); await stop();
});
it('ignores duplicate starts and honors cancellation while native init is pending', async () => {
  const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
  const p = rec.startRecording(notify); await flush(); await rec.startRecording(notify); await rec.stopRecording(notify);
  init.resolve(); await p; expect(mockInit).toHaveBeenCalledTimes(1); expect(states.at(-1)?.isRecording).toBe(false);
  expect(mockDeactivate).toHaveBeenCalled();
});
it('replaces a live take without leaking its old timer or subscription', async () => {
  await rec.startRecording(notify); await rec.startRecording(notify); await jest.advanceTimersByTimeAsync(1000);
  expect(states.filter(s => s.duration === 1)).toHaveLength(1); expect(mockStop).toHaveBeenCalledTimes(1); await stop();
});
it('releases normal keep-awake before an Eyes-closed replacement', async () => {
  await rec.startRecording(notify);
  mockEyesClosedRecordingEnabled = true;
  await rec.startRecording(notify);
  expect(mockDeactivate).toHaveBeenCalledWith('goodparts.recording');
  await stop();
});
it('continues a take when best-effort keep-awake telemetry throws', async () => {
  mockActivate.mockRejectedValue(new Error('awake'));
  mockCapture.mockImplementation(() => { throw new Error('telemetry'); });
  await rec.startRecording(notify);
  await flush();
  mockPcm('AAE=');
  await stop();
  expect(mockClose).toHaveBeenCalled();
});
it('contains UI, telemetry, keep-awake and native teardown failures', async () => {
  mockActivate.mockRejectedValue(new Error('awake')); mockDeactivate.mockRejectedValue(new Error('awake'));
  mockRemove.mockImplementation(() => { throw new Error('remove'); }); mockFocusRemove.mockImplementation(() => { throw new Error('focus'); });
  await rec.startRecording(notify); mockPcm('AAE='); mockStop.mockRejectedValueOnce(new Error('stop'));
  mockAudioMode.mockRejectedValueOnce(new Error('restore'));
  await stop(); expect(mockClose).toHaveBeenCalled();
  mockActivate.mockResolvedValue(undefined); mockDeactivate.mockResolvedValue(undefined);
  mockCapture.mockImplementation(() => { throw new Error('telemetry'); });
  await rec.startRecording(() => { throw new Error('UI'); });
  mockAudioMode.mockRejectedValueOnce(new Error('restore'));
  await rec.stopRecording(() => { throw new Error('UI'); });
});
it.each([true, false])('warns once then stops at the cap, optional callbacks=%s', async present => {
  const warning = jest.fn(() => { throw new Error('UI'); }); const auto = jest.fn(() => { throw new Error('UI'); });
  await rec.startRecording(notify, present ? { onApproachingLimit: warning, onAutoStop: auto } : {});
  mockPcm('AAE='); await jest.advanceTimersByTimeAsync(1801000); await flush();
  expect(mockStop).toHaveBeenCalledTimes(1);
  if (present) { expect(warning).toHaveBeenCalledTimes(1); expect(auto).toHaveBeenCalledWith(null, 'capped', true); }
  expect(runtime.persistedJobs[0].durationSec).toBe(1800);
});
it('stops on iOS backgrounding and joins an in-flight automatic stop', async () => {
  const ending = deferred<void>(); mockStop.mockReturnValueOnce(ending.promise);
  const auto = jest.fn(); await rec.startRecording(notify, { onAutoStop: auto }); mockPcm('AAE=');
  mockAppState('active'); mockAppState('background');
  const manual = rec.stopRecording(notify); ending.resolve(); await manual; await flush();
  expect(auto).toHaveBeenCalledWith(null, 'backgrounded', true); expect(mockStop).toHaveBeenCalledTimes(1);
});
it('keeps Android brief pauses, and the grace timer still ends a sustained one where timers run', async () => {
  mockOs = 'android'; await rec.startRecording(notify); mockPcm('AAE=');
  mockAppState('background'); mockAppState('background'); mockAppState('active');
  // Past the whole window: the return must have cleared the armed timer, not just outrun it.
  await jest.advanceTimersByTimeAsync(15_000); expect(mockStop).not.toHaveBeenCalled();
  // A headless task (a background push) can un-pause Android's JS timers while the app is away.
  mockAppState('background'); await jest.advanceTimersByTimeAsync(10_000); expect(mockStop).toHaveBeenCalledTimes(1);
});
it('keeps an Eyes-closed Android take through display-off without keep-awake', async () => {
  mockOs = 'android'; mockEyesClosedRecordingEnabled = true;
  await rec.startRecording(notify); mockPcm('AAE=');
  expect(mockActivate).not.toHaveBeenCalled();
  mockDisplayInteractive = false; mockAppState('background'); await jest.advanceTimersByTimeAsync(60_000);
  mockPcm('AAE='); await flush();
  expect(mockStop).not.toHaveBeenCalled();
  mockDisplayInteractive = true; mockAppState('active'); mockAppState('background');
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockStop).toHaveBeenCalledTimes(1);
  expect(mockDeactivate).not.toHaveBeenCalled();
});
describe('an Android take whose app is away (GOO-742: JS timers pause, the PCM stream does not)', () => {
  // setSystemTime moves Date.now() without firing any timer, which is what Android does to a
  // take while its app is away. PCM events are not timers, so they keep arriving.
  const away = (ms: number) => jest.setSystemTime(Date.now() + ms);
  const PRE = new Uint8Array([0, 1, 2, 3]), AWAY = new Uint8Array([4, 5, 6, 7]);
  async function leaveMidTake(auto = jest.fn()) {
    mockOs = 'android';
    await rec.startRecording(notify, { onAutoStop: auto }); mockPcm('AAECAw==');
    await jest.advanceTimersByTimeAsync(3000);
    mockAppState('background'); mockPcm('BAUGBw==');
    return auto;
  }

  it('ends the take on the return when the app was away past the grace, cut where it left', async () => {
    const auto = await leaveMidTake();
    away(60_000); mockAppState('active'); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'backgrounded', true);
    expect(wrotePcm(PRE)).toBe(true);
    expect(wrotePcm(AWAY)).toBe(false);
    expect(runtime.persistedJobs[0].durationSec).toBe(3);
  });

  it('ends the take while the app is still away, on the PCM stream clock, without waiting for a timer', async () => {
    const auto = await leaveMidTake();
    away(10_000); mockPcm('CAkKCw=='); await flush();
    expect(mockStop).toHaveBeenCalledTimes(1);
    expect(auto).toHaveBeenCalledWith(null, 'backgrounded', true);
    expect(wrotePcm(AWAY)).toBe(false);
    expect(runtime.persistedJobs).toHaveLength(1);
    expect(mockBreadcrumb).toHaveBeenCalledWith('recording', 'Recording auto-stopped', { durationSec: 3, reason: 'backgrounded' });
  });

  it('keeps a take through a pause shorter than the grace, with the pause in its audio and duration', async () => {
    await leaveMidTake();
    away(9_000); mockPcm('CAkKCw=='); mockAppState('active'); await flush();
    expect(mockStop).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith('recording', 'Recording kept through brief pause', expect.any(Object));
    await stop();
    expect(wrotePcm(AWAY)).toBe(true);
    expect(runtime.persistedJobs[0].durationSec).toBe(12);
  });

  it('reports a mic the OS silenced while away as leaving the app, and cuts the take there', async () => {
    const auto = await leaveMidTake();
    mockFocus('silenced'); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'backgrounded', true);
    expect(wrotePcm(AWAY)).toBe(false);
  });

  it('still reports another app taking focus while away as an interruption, cut where the app left', async () => {
    // Only 'silenced' means the user left; a call or another app's focus loss is an interruption.
    const auto = await leaveMidTake();
    mockFocus('transient-loss'); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'interrupted', true);
    expect(wrotePcm(AWAY)).toBe(false);
  });

  it('still reports a focus loss in the foreground as an interruption', async () => {
    mockOs = 'android'; const auto = jest.fn();
    await rec.startRecording(notify, { onAutoStop: auto }); mockPcm('AAE=');
    // Not a departure, so the stop keeps Android's usual drain for the in-flight buffer.
    mockFocus('loss'); await jest.advanceTimersByTimeAsync(500);
    expect(auto).toHaveBeenCalledWith(null, 'interrupted', true);
  });

  it('caps an Eyes-closed take by the clock while its screen is off and timers are paused', async () => {
    mockOs = 'android'; mockEyesClosedRecordingEnabled = true; const auto = jest.fn();
    await rec.startRecording(notify, { onAutoStop: auto }); mockPcm('AAE=');
    mockDisplayInteractive = false; mockAppState('background');
    away(30 * 60 * 1000); mockPcm('AAE='); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'capped', true);
    expect(runtime.persistedJobs[0].durationSec).toBe(1800);
  });

  it('measures the grace from the latest departure after a return inside the window', async () => {
    const auto = await leaveMidTake();
    away(5_000); mockAppState('active');
    away(1_000); mockAppState('background');
    // 12 s since the first departure, but only 6 s since this one.
    away(6_000); mockPcm('AAE='); await flush();
    expect(mockStop).not.toHaveBeenCalled();
    away(4_000); mockPcm('AAE='); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'backgrounded', true);
  });

  it('lets the released mic settle before an immediate next take, as the skipped drain did', async () => {
    await leaveMidTake();
    away(60_000); mockAppState('active'); await flush();
    mockInit.mockClear();
    const next = rec.startRecording(notify); await flush();
    // The departure cut skipped the 300 ms drain that let the native AudioRecord release.
    expect(mockInit).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(300);
    expect(mockInit).toHaveBeenCalledTimes(1);
    await next; await stop();
  });

  it('never opens the mic for a take cancelled while it waits for the released one', async () => {
    await leaveMidTake();
    away(60_000); mockAppState('active'); await flush();
    mockInit.mockClear();
    const next = rec.startRecording(notify); await flush();
    const cancel = rec.stopRecording(notify);
    await jest.advanceTimersByTimeAsync(500); await Promise.all([cancel, next]);
    expect(mockInit).not.toHaveBeenCalled();
    expect(states.at(-1)?.isRecording).toBe(false);
  });

  describe('a take that goes live after the app has left (GOO-747: no listener is installed until the commit)', () => {
    // The first buffer is what start() waits for, so leaving here lands before the commit.
    const leaveWhileStarting = (state: string) => mockStart.mockImplementation(() => {
      mockAppState(state); mockPcm(''); mockPcm('AAE=');
    });

    it('marks an Android take departed at the commit, so the grace runs from there', async () => {
      mockOs = 'android'; const auto = jest.fn(); leaveWhileStarting('background');
      await rec.startRecording(notify, { onAutoStop: auto });
      // Still inside the grace: the take is live, as it would be after leaving a live take.
      expect(states).toContainEqual(expect.objectContaining({ isRecording: true }));
      away(9_000); mockPcm('AAE='); await flush();
      expect(mockStop).not.toHaveBeenCalled();
      away(1_000); mockPcm('BAUGBw=='); await flush();
      expect(auto).toHaveBeenCalledWith(null, 'backgrounded', expect.any(Boolean));
      expect(wrotePcm(AWAY)).toBe(false);
    });

    it('ends an iOS take at the commit, and never shows it live', async () => {
      const auto = jest.fn(); leaveWhileStarting('inactive');
      await rec.startRecording(notify, { onAutoStop: auto }); await flush();
      expect(auto).toHaveBeenCalledWith(null, 'backgrounded', expect.any(Boolean));
      expect(mockStop).toHaveBeenCalledTimes(1);
      expect(states.some(s => s.isRecording === true)).toBe(false);
      expect(rec.isRecordingActive()).toBe(false);
    });

    it('keeps a take whose app came back before the commit', async () => {
      mockStart.mockImplementation(() => { mockAppState('inactive'); mockAppState('active'); mockPcm(''); mockPcm('AAE='); });
      await rec.startRecording(notify); await flush();
      expect(mockStop).not.toHaveBeenCalled();
      expect(states).toContainEqual(expect.objectContaining({ isRecording: true }));
      await stop();
    });

    it('marks an Android take departed at the commit when the app left while the start was preparing', async () => {
      // No take listener exists yet, and by the time start() runs the app is already away.
      mockOs = 'android'; const auto = jest.fn();
      mockAudioMode.mockImplementationOnce(async () => { mockAppState('background'); });
      await rec.startRecording(notify, { onAutoStop: auto });
      away(10_000); mockPcm('BAUGBw=='); await flush();
      expect(auto).toHaveBeenCalledWith(null, 'backgrounded', expect.any(Boolean));
      expect(wrotePcm(AWAY)).toBe(false);
    });

    it('ends an iOS take at the commit when the app left while the start was preparing', async () => {
      const auto = jest.fn();
      mockAudioMode.mockImplementationOnce(async () => { mockAppState('inactive'); mockAppState('background'); });
      await rec.startRecording(notify, { onAutoStop: auto }); await flush();
      expect(auto).toHaveBeenCalledWith(null, 'backgrounded', expect.any(Boolean));
      expect(states.some(s => s.isRecording === true)).toBe(false);
    });

    it("keeps an Android take through the permission dialog's pause, once the app is back by the commit", async () => {
      mockOs = 'android';
      mockPermission.mockImplementationOnce(async () => { mockAppState('background'); mockAppState('active'); return { granted: true }; });
      await rec.startRecording(notify);
      away(60_000); mockPcm('AAE='); await flush();
      expect(mockStop).not.toHaveBeenCalled();
      await stop();
    });

    it('keeps an iOS take that started while the app was still coming back from the permission prompt', async () => {
      // Read before start(); the return to 'active' is a change a live take would ignore anyway.
      mockCurrentState = 'inactive';
      await rec.startRecording(notify); await flush();
      expect(mockStop).not.toHaveBeenCalled();
      mockAppState('active'); await flush();
      expect(mockStop).not.toHaveBeenCalled();
      await stop();
    });

    it('reports a mic the OS silenced while it started, after the app left, as leaving the app', async () => {
      mockOs = 'android'; const auto = jest.fn();
      mockStart.mockImplementation(() => { mockAppState('background'); mockFocus('silenced'); mockPcm(''); mockPcm('AAE='); });
      await rec.startRecording(notify, { onAutoStop: auto }); await flush();
      expect(auto).toHaveBeenCalledWith(null, 'backgrounded', expect.any(Boolean));
    });

    it('keeps an Eyes-closed Android take whose screen went off before the commit', async () => {
      mockOs = 'android'; mockEyesClosedRecordingEnabled = true;
      mockStart.mockImplementation(() => { mockDisplayInteractive = false; mockAppState('background'); mockPcm(''); mockPcm('AAE='); });
      await rec.startRecording(notify);
      away(60_000); mockPcm('AAE='); await flush();
      expect(mockStop).not.toHaveBeenCalled();
    });
  });

  describe("Android's drain for the buffer in flight at a stop (GOO-483)", () => {
    const LATE = new Uint8Array([8, 9, 10, 11]);
    // The recording thread emits its last read after the native stop resolves.
    const emitAfterStop = () => mockStop.mockImplementation(async () => { setTimeout(() => mockPcm('CAkKCw=='), 100); });

    it('keeps it on a stop in the foreground', async () => {
      mockOs = 'android'; await rec.startRecording(notify); mockPcm('AAECAw==');
      emitAfterStop(); await stop();
      expect(wrotePcm(LATE)).toBe(true);
      expect(mockAppListeners.size).toBe(0);
    });

    it('ignores a return to the foreground during it', async () => {
      mockOs = 'android'; await rec.startRecording(notify); mockPcm('AAECAw==');
      emitAfterStop(); const stopping = rec.stopRecording(notify); await flush();
      mockAppState('active'); await flush();
      expect(runtime.persistedJobs).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(300); await stopping;
      expect(wrotePcm(LATE)).toBe(true);
    });

    it('ends it when the app leaves during it, so the save does not wait for the return (GOO-747)', async () => {
      mockOs = 'android'; await rec.startRecording(notify); mockPcm('AAECAw==');
      emitAfterStop(); const stopping = rec.stopRecording(notify);
      // The in-flight buffer lands at 100 ms and is kept; the app leaves at 200 ms.
      await jest.advanceTimersByTimeAsync(200);
      expect(runtime.persistedJobs).toHaveLength(0);
      mockAppState('background'); await flush(); await stopping;
      // No timer ran after the leave: Android has them paused.
      expect(runtime.persistedJobs).toHaveLength(1);
      expect(wrotePcm(LATE)).toBe(true);
      expect(mockAppListeners.size).toBe(0);
    });

    it('skips it for a start cancelled after the app has already left, so the cancel needs no timer', async () => {
      // A cancel during the start stops a capture no take listener watched: nothing read the app state.
      mockOs = 'android';
      const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
      const starting = rec.startRecording(notify); await flush();
      mockAppState('background');
      let cancelled = false;
      const cancelling = rec.stopRecording(notify).then(() => { cancelled = true; });
      await flush();
      expect(cancelled).toBe(true);
      expect(mockAppListeners.size).toBe(0);
      init.resolve(); await Promise.all([starting, cancelling]);
    });

    it('lets the mic settle for the rest of a drain the leave cut short, before the next take', async () => {
      mockOs = 'android'; await rec.startRecording(notify); mockPcm('AAECAw==');
      const stopping = rec.stopRecording(notify);
      await jest.advanceTimersByTimeAsync(200);
      mockAppState('background'); await flush(); await stopping;
      mockAppState('active'); mockInit.mockClear();
      const next = rec.startRecording(notify); await flush();
      // Measured from the stop: 100 ms of the 300 remain.
      await jest.advanceTimersByTimeAsync(99);
      expect(mockInit).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(mockInit).toHaveBeenCalledTimes(1);
      await next; await stop();
    });

    it('skips it for a take cut at a departure, so the save needs no timer', async () => {
      await leaveMidTake(); emitAfterStop();
      away(60_000); mockAppState('active'); await flush();
      expect(runtime.persistedJobs).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(500);
      expect(wrotePcm(LATE)).toBe(false);
    });
  });
});
describe('onSaveSettled (GOO-731: a take reports its own save outcome, under its own key)', () => {
  it('reports saved for a clean stop', async () => {
    const settled = jest.fn();
    await rec.startRecording(notify, { onSaveSettled: settled }, 'p1', null, 'card-1'); mockPcm('AAE=');
    await stop();
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith('card-1', true);
  });
  it('reports failed when the job cannot be persisted', async () => {
    const settled = jest.fn();
    await rec.startRecording(notify, { onSaveSettled: settled }, 'p1', null, 'card-1'); mockPcm('AAE=');
    mockSetItem.mockRejectedValue(new Error('full')); await stop();
    expect(settled).toHaveBeenCalledWith('card-1', false);
  });
  it('reports failed when the stop path throws', async () => {
    const settled = jest.fn();
    await rec.startRecording(notify, { onSaveSettled: settled }, null, null, 'daily'); mockPcm('AAE=');
    mockWrite.mockImplementation(() => { throw new Error('write'); }); await stop();
    expect(settled).toHaveBeenCalledWith('daily', false);
  });
  it('reports a failed save even after a newer take owns the session, where no error is shown', async () => {
    const settledA = jest.fn();
    await rec.startRecording(notify, { onSaveSettled: settledA }, 'p1', null, 'card-a'); mockPcm('AAE=');
    let failPersist!: (e: Error) => void;
    mockSetItem.mockReturnValueOnce(new Promise<void>((_resolve, reject) => { failPersist = reject; }));
    const stoppingA = rec.stopRecording(notify); await flush();
    expect(mockSetItem).toHaveBeenCalled(); // A's persist is in flight
    await rec.startRecording(notify, {}, 'p2', null, 'card-b'); // claims the audio session
    states = [];
    failPersist(new Error('full')); await jest.advanceTimersByTimeAsync(500); await stoppingA; await flush();
    expect(settledA).toHaveBeenCalledWith('card-a', false);
    expect(states.some(s => s.error)).toBe(false);
    await stop();
  });
  it('reports the outcome of an auto-stopped take, and keeps the key through adoption', async () => {
    await rec.startRecording(notify, { onSaveSettled: jest.fn() }, 'p1', null, 'card-1'); mockPcm('AAE=');
    const adopted = jest.fn();
    rec.adoptLiveRecording(notify, { onSaveSettled: adopted });
    mockAppState('background'); await flush();
    expect(adopted).toHaveBeenCalledWith('card-1', true);
  });
  it('tells an auto-stop whether its take was saved', async () => {
    const auto = jest.fn();
    await rec.startRecording(notify, { onAutoStop: auto }, 'p1', null, 'card-1'); mockPcm('AAE=');
    mockSetItem.mockRejectedValue(new Error('full'));
    mockAppState('background'); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'backgrounded', false);
    expect(states.some(s => s.error === 'Could not save your recording. Try again.')).toBe(true);
  });
  it('reports a throwing outcome callback instead of breaking the stop', async () => {
    await rec.startRecording(notify, { onSaveSettled: () => { throw new Error('UI'); } }, 'p1', null, 'card-1'); mockPcm('AAE=');
    await expect(stop()).resolves.toBeNull();
    expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ tags: { flow: 'saveSettledCallback' } }));
  });
  // GOO-732: RecordingProvider speaks each failed save it is told of, so a take cancelled while
  // the mic opens (the stopRequested path) must never report one.
  it('reports nothing for a start cancelled while the mic opens', async () => {
    const settled = jest.fn();
    const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
    const starting = rec.startRecording(notify, { onSaveSettled: settled }, 'p1', null, 'card-1'); await flush();
    await rec.stopRecording(notify); init.resolve(); await starting; await flush();
    expect(settled).not.toHaveBeenCalled();
    expect(states.at(-1)?.isRecording).toBe(false);
    expect(states.some(s => s.error)).toBe(false);
    expect(runtime.persistedJobs).toHaveLength(0);
  });
});
describe('adoptLiveRecording (GOO-729: App Lock remounts RecordingProvider mid-take)', () => {
  it('returns null when no take is live or starting, including after a take has stopped', async () => {
    expect(rec.adoptLiveRecording(jest.fn())).toBeNull();
    await rec.startRecording(notify); mockPcm('AAE='); await stop();
    expect(rec.adoptLiveRecording(jest.fn())).toBeNull();
  });
  it('hands a live take to the remounted UI: ticks, the limit warning and the auto-stop reach it, not the unmounted one', async () => {
    // iOS: backgrounding stops at once, so the auto-stop lands before the 1800 s cap.
    const staleWarn = jest.fn(), staleAuto = jest.fn();
    await rec.startRecording(notify, { onApproachingLimit: staleWarn, onAutoStop: staleAuto }); mockPcm('AAE=');
    await jest.advanceTimersByTimeAsync(2000);
    const adopted: Partial<RecordingState>[] = []; const warn = jest.fn(); const auto = jest.fn();
    expect(rec.adoptLiveRecording(s => { adopted.push(s); }, { onApproachingLimit: warn, onAutoStop: auto }))
      .toEqual({ isRecording: true, duration: 2 });
    states = [];
    await jest.advanceTimersByTimeAsync(1797000);
    expect(adopted).toContainEqual({ duration: 3 }); expect(states).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1); expect(staleWarn).not.toHaveBeenCalled();
    mockAppState('background'); await jest.advanceTimersByTimeAsync(5000); await flush();
    expect(auto).toHaveBeenCalledWith(null, 'backgrounded', true); expect(staleAuto).not.toHaveBeenCalled();
    expect(adopted.at(-1)).toMatchObject({ isRecording: false });
    expect(runtime.persistedJobs).toHaveLength(1);
  });
  it('lets the remounted UI stop the take it adopted, keeping the audio', async () => {
    await rec.startRecording(notify); mockPcm('AAE=');
    const adopted: Partial<RecordingState>[] = []; const remounted = (s: Partial<RecordingState>) => { adopted.push(s); };
    rec.adoptLiveRecording(remounted);
    const p = rec.stopRecording(remounted); await jest.advanceTimersByTimeAsync(500); await p;
    expect(adopted.at(-1)).toMatchObject({ isRecording: false });
    expect(runtime.persistedJobs).toHaveLength(1);
  });
  it('adopts a take that is still starting, so the remounted UI learns when it goes live', async () => {
    const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
    const p = rec.startRecording(notify); await flush();
    const adopted: Partial<RecordingState>[] = [];
    expect(rec.adoptLiveRecording(s => { adopted.push(s); })).toEqual({ isRecording: false, duration: 0 });
    init.resolve(); await p;
    expect(adopted).toContainEqual(expect.objectContaining({ isRecording: true }));
    expect(states.some(s => s.isRecording === true)).toBe(false);
    await stop();
  });
});
it('ignores focus gain but stops on focus loss, including a denied focus request', async () => {
  mockFocusRequest.mockReturnValue('denied'); await rec.startRecording(notify); mockPcm('AAE=');
  mockFocus('gain'); expect(mockStop).not.toHaveBeenCalled(); mockFocus('loss'); await flush();
  expect(mockStop).toHaveBeenCalledTimes(1);
});
it('applies an interruption latched during native initialization without leaving timers', async () => {
  const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
  const p = rec.startRecording(notify); await flush(); mockFocus('silenced'); init.resolve(); await p; await flush();
  expect(mockStop).toHaveBeenCalledTimes(1); states = [];
  await jest.advanceTimersByTimeAsync(1000); expect(states.some(s => s.duration !== undefined)).toBe(false);
});
it('waits for automatic teardown before enabling the next audio session', async () => {
  const ending = deferred<void>(); mockStop.mockReturnValueOnce(ending.promise);
  await rec.startRecording(notify); mockAppState('background');
  const p = rec.startRecording(notify); await flush(); expect(mockInit).toHaveBeenCalledTimes(1);
  ending.resolve(); await p; expect(mockInit).toHaveBeenCalledTimes(2); await stop();
});
it('bounds a stalled automatic stop and suppresses its stale UI updates', async () => {
  const ending = deferred<void>(); mockStop.mockReturnValueOnce(ending.promise);
  await rec.startRecording(notify); mockAppState('background'); const p = rec.startRecording(notify);
  await jest.advanceTimersByTimeAsync(30000); await p; states = []; ending.resolve(); await flush();
  expect(states).toEqual([]); await stop();
});
it('keeps a concurrent manual finalize from resetting a newer session', async () => {
  const ending = deferred<void>(); mockStop.mockReturnValueOnce(ending.promise);
  await rec.startRecording(notify); const p = rec.stopRecording(notify); await rec.stopRecording(notify);
  await rec.startRecording(notify); states = []; ending.resolve(); await p;
  expect(states).toEqual([]); await stop();
});
it('stopping an idle recorder is safe and engine preparation/release follow the selector', async () => {
  await rec.stopRecording(notify); const progress = jest.fn(); await rec.prefetchWhisperModel(progress); rec.releaseWhisper();
  expect(mockPrepare).toHaveBeenCalledWith(progress); expect(mockRelease).toHaveBeenCalled();
  mockEngine = 'whisperOnDevice'; await rec.prefetchWhisperModel(); rec.releaseWhisper();
  expect(mockWhisperPrepare).toHaveBeenCalled();
  mockEngine = 'unknown'; await rec.prefetchWhisperModel();
});
it('reports transcription in-flight state from the queue runtime', () => {
  expect(rec.isTranscriptionInFlight()).toBe(false);
  runtime.transcribeInFlight = true;
  expect(rec.isTranscriptionInFlight()).toBe(true);
  runtime.transcribeInFlight = false;
});

it('deduplicates discards and reports a retry whose durable record is missing', async () => {
  await flush();
  expect(await rec.retryTranscription('missing')).toBe('missing');
  const deletion = deferred<void>(); mockDelete.mockReturnValueOnce(deletion.promise);
  const first = rec.discardTranscription('missing'); const second = rec.discardTranscription('missing');
  expect(second).toBe(first); deletion.resolve(); await first;
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'retryTranscription' } });
});

it('rejects conflicting merged owners and reports unavailable merge storage', async () => {
  await flush();
  runtime.mergedOwners = [{ from: 'anon', to: 'u1' }];
  expect(await rec.adoptMergedTakes({ from: 'anon', to: 'u2' })).toBe(false);
  mockGetItem.mockRejectedValue(new Error('storage'));
  expect(await rec.adoptMergedTakes({ from: 'anon2', to: 'u1' })).toBe(false);
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'readMergedOwners' } });
});

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const OWNERS_KEY = 'goodparts.transcriptionQueue.mergedOwners.v1';
function reload() {
  jest.isolateModules(() => { rec = require('../recording'); speech = require('../insightSpeech'); runtime = require('../transcriptionQueueRuntime').queueRuntime; });
  rec.configureTranscription(cb);
}
it.each([false, true])('startup removes missing records and orphan WAVs, write fails=%s', async fails => {
  await flush(); uid = null;
  const jobs = [{ jobId: 'abc', uid: 'u1', wavUri: 'old', createdAt: 1, durationSec: 10, promptId: null }];
  mockGetItem.mockImplementation(async key => key === QUEUE_KEY ? JSON.stringify(jobs) : null);
  mockList.mockResolvedValue(['recording-orphan.wav']);
  if (fails) mockSetItem.mockRejectedValue(new Error('full'));
  reload(); await flush();
  expect(runtime.persistedJobs).toHaveLength(fails ? 1 : 0);
  expect(mockDelete).toHaveBeenCalledWith('file:///docs/whisper/recording-orphan.wav', { idempotent: true });
});
it('reports startup merge-read and malformed job failures without deleting unknown audio', async () => {
  await flush(); uid = null;
  mockGetItem.mockImplementation(async key => { if (key === OWNERS_KEY) throw new Error('read'); return '[null]'; });
  reload(); await flush();
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'readMergedOwners' } });
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'readPersistedQueue' } });
  expect(mockDelete).not.toHaveBeenCalled();
});
it('replaces corrupt merge metadata and recovers its write chain after reporting throws', async () => {
  await flush();
  mockGetItem.mockResolvedValue('corrupt');
  expect(await rec.adoptMergedTakes({ from: 'a', to: 'u1' })).toBe(true);
  expect(mockMessage).toHaveBeenCalledWith('merged take owners unreadable', expect.anything());
  mockGetItem.mockRejectedValueOnce(new Error('read'));
  mockCapture.mockImplementationOnce(() => { throw new Error('report'); });
  await expect(rec.adoptMergedTakes({ from: 'b', to: 'u1' })).rejects.toThrow('report');
  await flush();
  mockGetItem.mockResolvedValue(null);
  expect(await rec.adoptMergedTakes({ from: 'c', to: 'u1' })).toBe(true);
});
it('adopts queued ownerless jobs once and leaves unchanged snapshots alone', async () => {
  await flush(); uid = null;
  const job = { jobId: '1', uid: null, wavUri: 'take.wav', createdAt: 1, durationSec: 10, promptId: null };
  runtime.queueState = { activeId: null, queue: [job] }; runtime.persistedJobs = [job];
  await rec.adoptOwnerlessTakesFor('u1');
  expect(runtime.queueState.queue[0].uid).toBe('u1');
  const count = mockSetItem.mock.calls.length;
  await rec.adoptOwnerlessTakesFor('u1');
  expect(mockSetItem).toHaveBeenCalledTimes(count);
});
it.each(['startup', 'adoption'])('does not replay cards after the account changes during %s', async phase => {
  await flush();
  const hold = deferred<void>();
  if (phase === 'startup') runtime.startupPromise = hold.promise;
  else runtime.persistChain = hold.promise;
  const p = rec.resumeTranscriptionForSession(); await flush(); uid = 'u2'; hold.resolve(); await p;
  expect(cb.onPending).not.toHaveBeenCalled();
});
it('reports failures in background restamping and session resume', async () => {
  await flush();
  runtime.startupPromise = Promise.reject(new Error('startup failed'));
  const adopted = rec.adoptMergedTakes({ from: 'a', to: 'u1' });
  await rec.resumeTranscriptionForSession(); await adopted; await flush();
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'adoptMergedTakes' } });
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'resumeTranscriptionForSession' } });
});
it('does not put a late save failure onto the next recording', async () => {
  await rec.startRecording(notify); mockPcm('AAE=');
  const write = deferred<void>(); mockSetItem.mockImplementationOnce(() => write.promise.then(() => { throw new Error('full'); }));
  const p = rec.stopRecording(notify); await flush(); await rec.startRecording(notify); states = [];
  write.resolve(); await p; expect(states).toEqual([]); await stop();
});
it('does not put a late native write error onto the next recording', async () => {
  await rec.startRecording(notify); mockPcm('AAE=');
  const mkdir = deferred<void>(); mockMkdir.mockImplementationOnce(() => mkdir.promise.then(() => { throw new Error('io'); }));
  const p = rec.stopRecording(notify); await flush(); await rec.startRecording(notify); states = [];
  mkdir.resolve(); await p; expect(states).toEqual([]); await stop();
});
it('clears an old timer and subscription if its replacement fails before capture setup', async () => {
  await rec.startRecording(notify); mockPermission.mockRejectedValueOnce(new Error('request'));
  await rec.startRecording(notify); states = []; await jest.advanceTimersByTimeAsync(1000);
  expect(states).toEqual([]); expect(mockAppRemove).toHaveBeenCalled();
});
it.each(['replace', 'cancel', 'failure'])('contains rejected best-effort capture teardown: %s', async path => {
  // A native-stop report can throw too; its rejection must not strand a new start/cancel.
  mockCapture.mockImplementation((_error, context) => { if (context.tags.flow === 'pcmStreamStop') throw new Error('report'); });
  if (path === 'replace') {
    await rec.startRecording(notify); mockStop.mockRejectedValueOnce(new Error('stop'));
    await rec.startRecording(notify);
  } else if (path === 'cancel') {
    const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
    const p = rec.startRecording(notify); await flush(); await rec.stopRecording(notify);
    init.resolve(); await p;
  } else {
    mockStart.mockImplementationOnce(() => { throw new Error('start'); });
    mockStop.mockRejectedValueOnce(new Error('stop')); await rec.startRecording(notify);
  }
  await flush(); await stop();
});
it('ignores a background callback already queued when manual stop clears its timer', async () => {
  mockOs = 'android'; const timers = jest.spyOn(global, 'setTimeout');
  await rec.startRecording(notify);
  // The grace shares its 10 s with the audio-session bound, so take the timer 'background' armed.
  const before = timers.mock.calls.length; mockAppState('background');
  const timer = timers.mock.calls.slice(before).find(([, delay]) => delay === 10_000)![0] as () => void;
  await stop(); timer(); await flush(); expect(mockStop).toHaveBeenCalledTimes(1);
});
it('ignores already-queued cap callbacks after teardown begins or finishes', async () => {
  const timers = jest.spyOn(global, 'setInterval'); const ending = deferred<void>();
  mockStop.mockReturnValueOnce(ending.promise);
  await rec.startRecording(notify); const tick = timers.mock.calls[0][0] as () => void;
  await jest.advanceTimersByTimeAsync(1800000); tick();
  expect(mockStop).toHaveBeenCalledTimes(1);
  ending.resolve(); await flush(); tick();
  expect(mockStop).toHaveBeenCalledTimes(1);
});

it('does not rewrite a merged-owner list already persisted identically', async () => {
  await flush();
  const owner = { from: 'a', to: 'u1' };
  mockGetItem.mockResolvedValue(JSON.stringify([owner]));
  expect(await rec.adoptMergedTakes(owner)).toBe(true);
  expect(mockSetItem).not.toHaveBeenCalled();
});
it('contains a startup reporting failure without losing the startup promise', async () => {
  await flush();
  mockGetItem.mockRejectedValueOnce(new Error('read'));
  mockCapture.mockImplementationOnce(() => { throw new Error('report'); });
  reload(); await flush();
  expect(mockCapture).toHaveBeenCalledWith(new Error('report'), { tags: { flow: 'transcriptionStartup' } });
  await expect(rec.pendingTakeCount()).resolves.toBeNull();
});

it('waits for cancellation teardown failures without reporting a live take', async () => {
  const init = deferred<void>(); mockInit.mockReturnValueOnce(init.promise);
  mockCapture.mockImplementation((_error, context) => { if (context.tags.flow === 'pcmStreamStop') throw new Error('report'); });
  mockStop.mockRejectedValueOnce(new Error('stop'));
  const starting = rec.startRecording(notify); await flush();
  await rec.stopRecording(notify); init.resolve(); await starting;
  expect(states.some(s => s.isRecording)).toBe(false);
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'recordingCancelDuringStart' } });
});
it('cancels while permission is pending before a capture exists', async () => {
  const permission = deferred<{ granted: boolean }>(); mockPermission.mockReturnValueOnce(permission.promise);
  const starting = rec.startRecording(notify); await flush();
  await rec.stopRecording(notify); permission.resolve({ granted: true }); await starting;
  expect(states.some(s => s.isRecording)).toBe(false);
});

it('blocks speech during both microphone startup and capture', async () => {
  expect(rec.isRecordingActive()).toBe(false);
  const start = rec.startRecording(notify);
  expect(rec.isRecordingActive()).toBe(true);
  await start;
  expect(rec.isRecordingActive()).toBe(true);
  await stop();
  expect(rec.isRecordingActive()).toBe(false);
});

it('awaits speech stop before touching the microphone audio mode', async () => {
  await speech.playInsightSpeech('insight', 'Reflection', () => !rec.isRecordingActive(), jest.fn());
  const stopping = deferred<void>();
  mockSpeechStop.mockReturnValueOnce(stopping.promise);
  const start = rec.startRecording(notify);
  await flush();
  expect(mockAudioMode).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
  stopping.resolve();
  await start;
  expect(mockStart).toHaveBeenCalled();
  await stop();
});

it('keeps the mic closed when speech cannot be stopped', async () => {
  await speech.playInsightSpeech('insight', 'Reflection', () => !rec.isRecordingActive(), jest.fn());
  mockSpeechStop.mockRejectedValueOnce(new Error('speech stop failed'));
  await rec.startRecording(notify);
  expect(mockStart).not.toHaveBeenCalled();
  expect(rec.isRecordingActive()).toBe(false);
  // The native failure is translated: insightSpeech's own bound rejects with a technical
  // string, and that must not be what the user reads.
  expect(states.at(-1)).toMatchObject({ error: 'Could not stop playback. Please try again.' });
});

it('refuses sign-in while native capture startup is pending', async () => {
  const permission = deferred<{ granted: boolean }>();
  mockPermission.mockReturnValueOnce(permission.promise);
  const starting = rec.startRecording(notify);
  expect(rec.holdRecordingForSignIn()).toBeNull();
  permission.resolve({ granted: false });
  await starting;
  const release = rec.holdRecordingForSignIn();
  expect(release).not.toBeNull();
  release!();
});

it('refuses sign-in while recording and while a detached take is saving', async () => {
  await rec.startRecording(notify);
  expect(rec.holdRecordingForSignIn()).toBeNull();
  const saving = deferred<void>();
  mockSetItem.mockReturnValueOnce(saving.promise);
  const stopping = rec.stopRecording(notify);
  await jest.advanceTimersByTimeAsync(500);
  expect(rec.isRecordingActive()).toBe(false);
  expect(rec.holdRecordingForSignIn()).toBeNull();
  saving.resolve();
  await stopping;
  expect(runtime.persistedJobs).toHaveLength(1);
  const release = rec.holdRecordingForSignIn();
  expect(release).not.toBeNull();
  release!();
});

it('blocks new recordings until every admitted sign-in settles, with idempotent release', async () => {
  const first = rec.holdRecordingForSignIn()!;
  const second = rec.holdRecordingForSignIn()!;
  first(); first();
  await rec.startRecording(notify);
  expect(mockPermission).not.toHaveBeenCalled();
  expect(states.at(-1)).toMatchObject({ error: 'Finish signing in before recording a new take.', isRecording: false });
  second();
  await rec.startRecording(notify);
  expect(rec.isRecordingActive()).toBe(true);
  await stop();
});

it('keeps sign-in closed for an older finalize after a newer take has finished', async () => {
  await rec.startRecording(notify);
  const oldNativeStop = deferred<void>();
  mockStop.mockReturnValueOnce(oldNativeStop.promise);
  const oldStop = rec.stopRecording(notify);
  await flush();
  await rec.startRecording(notify);
  await stop();
  expect(rec.isRecordingActive()).toBe(false);
  expect(rec.holdRecordingForSignIn()).toBeNull();
  oldNativeStop.resolve();
  await jest.advanceTimersByTimeAsync(500);
  await oldStop;
  const release = rec.holdRecordingForSignIn();
  expect(release).not.toBeNull();
  release!();
});

it('refuses sign-in during automatic stop and releases it after a failed save', async () => {
  await rec.startRecording(notify);
  const ending = deferred<void>();
  mockStop.mockReturnValueOnce(ending.promise);
  mockWrite.mockImplementation(() => { throw new Error('disk'); });
  mockAppState('background');
  expect(rec.holdRecordingForSignIn()).toBeNull();
  ending.resolve();
  await rec.stopRecording(notify);
  const release = rec.holdRecordingForSignIn();
  expect(release).not.toBeNull();
  release!();
});
