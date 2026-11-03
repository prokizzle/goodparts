import type { RecordingState } from '../recording';

const mockInit = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockPermission = jest.fn();
const mockRemove = jest.fn();
const mockWriteBytes = jest.fn();
let mockEmit: (chunk: string) => void;
let mockFocus: (type: string) => void;
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({
  init: (...args: unknown[]) => mockInit(...args),
  start: () => mockStart(),
  stop: () => mockStop(),
  on: (_event: string, emit: (chunk: string) => void) => {
    mockEmit = emit;
    return { remove: mockRemove };
  },
}));
jest.mock('expo-audio', () => ({
  AudioModule: {
    getRecordingPermissionsAsync: () => Promise.resolve({ granted: false, canAskAgain: true }),
    requestRecordingPermissionsAsync: () => mockPermission(),
  },
  setAudioModeAsync: async () => {},
}));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/', deleteAsync: async () => {},
  getInfoAsync: async () => ({ exists: true, size: 44 }),
  readDirectoryAsync: async () => [], makeDirectoryAsync: async () => {},
}));
jest.mock('expo-file-system', () => ({
  File: function File() { return { create: () => {}, open: () => require('../../../test-support/fileHandle58').fileHandle58((bytes: Uint8Array) => mockWriteBytes(bytes)) }; },
  FileMode: {},
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => {} }));
jest.mock('expo-network', () => ({}));
jest.mock('whisper.rn', () => ({}), { virtual: true });
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../audioFocus', () => ({
  requestRecordingFocus: () => 'unavailable', abandonRecordingFocus: () => {},
  subscribeAudioFocusChange: (listener: (type: string) => void) => { mockFocus = listener; return () => {}; },
}));
jest.mock('../../supabase/journal', () => ({}));
jest.mock('../transcriptionPreference', () => ({ onTranscriptionPreferenceLanded: () => () => {} }));
jest.mock('../transcription/registry', () => ({ activeTranscriberId: () => 'cloudAssemblyAI' }));
jest.mock('../transcription/cloudAssemblyAI', () => ({
  cloudAssemblyAITranscriber: { id: 'cloudAssemblyAI', prepare: async () => {} },
}));

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
let rec: typeof import('../recording');
let states: Partial<RecordingState>[];
const notify = (state: Partial<RecordingState>) => states.push(state);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockPermission.mockResolvedValue({ granted: true });
  mockInit.mockResolvedValue(undefined);
  mockStop.mockResolvedValue(undefined);
  states = [];
  jest.isolateModules(() => { rec = require('../recording'); });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

it('does not announce recording or tick until the first retained PCM buffer', async () => {
  let finishInit!: () => void;
  mockInit.mockReturnValue(new Promise<void>((resolve) => { finishInit = resolve; }));
  const starting = rec.startRecording(notify);
  await flush();
  expect(mockInit).toHaveBeenCalled();
  expect(states.some((s) => s.isRecording)).toBe(false);
  finishInit();
  await flush();
  expect(mockStart).toHaveBeenCalled();
  expect(states.some((s) => s.isRecording)).toBe(false);
  await jest.advanceTimersByTimeAsync(1000);
  expect(states.some((s) => (s.duration ?? 0) > 0)).toBe(false);
  mockEmit('AAECAw==');
  await starting;
  expect(states.filter((s) => s.isRecording)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(states.at(-1)).toMatchObject({ duration: 1 });
  await rec.stopRecording(notify);
  // The WAV is written in batches (goodparts-bs5): the 44-byte header, then exactly the PCM retained.
  const file = mockWriteBytes.mock.calls.flatMap(([bytes]) => Array.from(bytes as Uint8Array));
  expect(file.slice(44)).toEqual([0, 1, 2, 3]);
});

it('honors a stop during startup without ever claiming to be recording', async () => {
  const starting = rec.startRecording(notify);
  await flush();
  await rec.stopRecording(notify);
  mockEmit('AAECAw==');
  await starting;
  expect(states.some((s) => s.isRecording)).toBe(false);
  expect(mockStop).toHaveBeenCalled();
});

it('fails a stream that never delivers audio, clears the listener, and permits retry', async () => {
  const starting = rec.startRecording(notify);
  await flush();
  await jest.advanceTimersByTimeAsync(15000);
  await starting;
  expect(states.some((s) => s.isRecording)).toBe(false);
  expect(states.at(-1)?.error).toContain('Could not start recording');
  expect(mockRemove).toHaveBeenCalled();
  const retry = rec.startRecording(notify);
  await flush();
  mockEmit('AAECAw==');
  await retry;
  expect(states.at(-1)?.isRecording).toBe(true);
  await rec.stopRecording(notify);
});


it('does not reopen a native init that resolves after the startup timeout', async () => {
  let finishInit!: () => void;
  mockInit.mockReturnValue(new Promise<void>((resolve) => { finishInit = resolve; }));
  const starting = rec.startRecording(notify);
  await flush();
  await jest.advanceTimersByTimeAsync(15000);
  await starting;
  finishInit();
  await flush();
  expect(mockStart).not.toHaveBeenCalled();
  expect(states.some((s) => s.isRecording)).toBe(false);
});

it('does not announce recording when permission is denied', async () => {
  mockPermission.mockResolvedValue({ granted: false });
  await rec.startRecording(notify);
  expect(mockInit).not.toHaveBeenCalled();
  expect(states.at(-1)).toMatchObject({ isRecording: false, error: 'Microphone permission denied' });
});


it('honors focus loss during opening without leaking a recording timer', async () => {
  const starting = rec.startRecording(notify);
  await flush();
  mockFocus('silenced');
  mockEmit('AAECAw==');
  await starting;
  await flush();
  expect(states.some((s) => s.isRecording)).toBe(false);
  expect(mockStop).toHaveBeenCalled();
  states = [];
  await jest.advanceTimersByTimeAsync(1000);
  expect(states.some((s) => s.duration !== undefined)).toBe(false);
});
