import { Platform } from 'react-native';
/**
 * GOO-539 follow-up (PR #458 review, Copilot on recording.ts~2591): a stop tapped
 * while startRecording() is still opening the mic must stop the NATIVE stream
 * promptly, not merely flag the cancel and wait for the first buffer (or
 * CAPTURE_START_TIMEOUT_MS) to let the in-flight start() unwind on its own.
 */
import type { RecordingState } from '../recording';

const mockInit = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockPermission = jest.fn();
const mockRemove = jest.fn();
const mockSetItem = jest.fn();
let mockEmit: (chunk: string) => void;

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
  File: function File() { return { create: () => {}, open: () => require('../../../test-support/fileHandle58').fileHandle58(() => {}) }; },
  FileMode: {},
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => null,
  setItem: (...args: unknown[]) => mockSetItem(...args),
}));
jest.mock('expo-network', () => ({}));
jest.mock('whisper.rn', () => ({}), { virtual: true });
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../audioFocus', () => ({
  requestRecordingFocus: () => 'unavailable', abandonRecordingFocus: () => {},
  subscribeAudioFocusChange: () => () => {},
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

it('stops the native stream the moment a cancel arrives during startup, before any buffer, and persists nothing', async () => {
  const starting = rec.startRecording(notify);
  await flush();
  // Opening: init resolved, the native stream is running, waiting on the first buffer.
  expect(mockStart).toHaveBeenCalled();
  expect(mockStop).not.toHaveBeenCalled();

  const stopping = rec.stopRecording(notify);
  // The native stream must already be stopping — synchronously on the cancel call,
  // not after a buffer arrives or CAPTURE_START_TIMEOUT_MS (15s) elapses.
  expect(mockStop).toHaveBeenCalledTimes(1);
  await stopping;

  await starting;
  await flush();

  expect(states.some((s) => s.isRecording)).toBe(false);
  expect(states.some((s) => s.error !== undefined)).toBe(false);
  // No job was ever enqueued or persisted for this cancelled-before-audio take.
  expect(mockSetItem).not.toHaveBeenCalled();
  // No leaked capture: the native stop() was called exactly once (idempotent
  // teardown), not double-invoked by both the cancel and the in-flight start's
  // own post-cancel cleanup.
  expect(mockStop).toHaveBeenCalledTimes(1);
});

it('does not leak a live stream when the cancel lands before native start() has even opened the mic', async () => {
  let finishInit!: () => void;
  mockInit.mockReturnValue(new Promise<void>((resolve) => { finishInit = resolve; }));
  const starting = rec.startRecording(notify);
  await flush();
  expect(mockInit).toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();

  await rec.stopRecording(notify);
  finishInit();
  await starting;
  await flush();

  // Never went live: LiveAudioStream.start() must never fire for a take cancelled
  // before init even settled.
  expect(mockStart).not.toHaveBeenCalled();
  expect(states.some((s) => s.isRecording)).toBe(false);
  expect(mockSetItem).not.toHaveBeenCalled();
});

it('awaits the Android drain before cancellation completes and allows a fresh take afterward', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const starting = rec.startRecording(notify);
  await flush();
  let stopped = false;
  const stopping = rec.stopRecording(notify).then(() => { stopped = true; });
  await flush();
  expect(mockStop).toHaveBeenCalledTimes(1);
  expect(stopped).toBe(false);
  await jest.advanceTimersByTimeAsync(500);
  await Promise.all([starting, stopping]);
  expect(mockRemove).toHaveBeenCalledTimes(1);
  const retry = rec.startRecording(notify);
  await flush();
  expect(mockInit).toHaveBeenCalledTimes(2);
  mockEmit('AAE=');
  await retry;
  const finish = rec.stopRecording(notify);
  await jest.advanceTimersByTimeAsync(500);
  await finish;
  os.restore();
});
