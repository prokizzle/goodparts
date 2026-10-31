/**
 * GOO-539 follow-up (PR #458 review, Sentry on RecordModal.tsx~108): if the user
 * cancels during startup and mic initialisation then fails, the error path must
 * check the cancel flag — mirroring the successful-startup path's own check —
 * instead of surfacing a spurious "Failed to start recording".
 */
import type { RecordingState } from '../recording';

const mockInit = jest.fn();
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockPermission = jest.fn();
const mockRemove = jest.fn();

jest.mock('@fugood/react-native-audio-pcm-stream', () => ({
  init: (...args: unknown[]) => mockInit(...args),
  start: () => mockStart(),
  stop: () => mockStop(),
  on: (_event: string, emit: (chunk: string) => void) => {
    void emit;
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
  setItem: async () => {},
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

it('suppresses "Failed to start recording" when a cancelled startup subsequently fails to init', async () => {
  let rejectInit!: (e: Error) => void;
  mockInit.mockReturnValue(new Promise((_resolve, reject) => { rejectInit = reject; }));
  const starting = rec.startRecording(notify);
  await flush();

  await rec.stopRecording(notify);
  rejectInit(new Error('AudioRecord initialization failed'));
  await starting;
  await flush();

  expect(states.some((s) => s.isRecording)).toBe(false);
  expect(states.some((s) => s.error !== undefined)).toBe(false);
});

it('still shows "Failed to start recording" when init fails WITHOUT a cancel', async () => {
  let rejectInit!: (e: Error) => void;
  mockInit.mockReturnValue(new Promise((_resolve, reject) => { rejectInit = reject; }));
  const starting = rec.startRecording(notify);
  await flush();

  rejectInit(new Error('AudioRecord initialization failed'));
  await starting;
  await flush();

  // The real failure path is untouched — no cancel raced this init, so the error
  // still surfaces to the user (unlike the suppressed case above).
  expect(states.at(-1)?.error).toBeTruthy();
});
