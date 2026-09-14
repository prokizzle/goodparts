/**
 * The Retry / Discard / worker gate, driven through recording.ts itself (Copilot on PR #382).
 *
 * The decisions are pure and pinned in transcriptionQueue.test.ts. These tests pin the wiring
 * around them, which lives in recording.ts and is otherwise untested: the second Retry decision
 * after its await, the worker's checks before each irreversible step, the discard waiting for the
 * worker to let go, and the session resume leaving a take being discarded alone. Only the native
 * and network edges are mocked; the queue, persistence and drain run for real.
 */
import type { TranscriptionCallbacks } from '../recording';

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const WAV = 'file:///docs/whisper/recording-1.wav';

const mockStore = new Map<string, string>();
const mockSetItem = jest.fn();
const mockDeleteAsync = jest.fn();
const mockGetInfoAsync = jest.fn();
const mockReadDirectoryAsync = jest.fn();
const mockUploadAsync = jest.fn();
const mockPrepare = jest.fn();
const mockTranscribe = jest.fn();
const mockCreateUploadUrl = jest.fn();
const mockDeleteEntryAudio = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: (key: string, value: string) => mockSetItem(key, value),
  },
}));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  deleteAsync: (...args: unknown[]) => mockDeleteAsync(...args),
  getInfoAsync: (...args: unknown[]) => mockGetInfoAsync(...args),
  readDirectoryAsync: (...args: unknown[]) => mockReadDirectoryAsync(...args),
  uploadAsync: (...args: unknown[]) => mockUploadAsync(...args),
}));
jest.mock('expo-file-system', () => ({ File: function File() {}, FileMode: {} }));
jest.mock('expo-audio', () => ({ AudioModule: {}, setAudioModeAsync: () => Promise.resolve() }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake: () => {} }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: () => ({ remove: () => {} }),
}));
// Virtual: whisper.rn's package exports do not expose the root import recording.ts uses.
jest.mock('whisper.rn', () => ({ initWhisper: () => Promise.reject(new Error('not in tests')) }), { virtual: true });
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({}));
jest.mock('@sentry/react-native', () => ({ captureException: () => {}, addBreadcrumb: () => {} }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: () => {} }));
jest.mock('../audioFocus', () => ({
  abandonRecordingFocus: () => {},
  requestRecordingFocus: () => {},
  subscribeAudioFocusChange: () => () => {},
}));
jest.mock('../../supabase/journal', () => ({
  createEntryAudioUploadUrl: (...args: unknown[]) => mockCreateUploadUrl(...args),
  deleteEntryAudio: (...args: unknown[]) => mockDeleteEntryAudio(...args),
}));
// The cloud engine, so the drain never touches whisper's model download.
jest.mock('../transcription/registry', () => ({ activeTranscriberId: () => 'cloudAssemblyAI' }));
jest.mock('../transcription/cloudAssemblyAI', () => ({
  cloudAssemblyAITranscriber: {
    id: 'cloudAssemblyAI',
    isReady: () => Promise.resolve(true),
    prepare: (...args: unknown[]) => mockPrepare(...args),
    transcribe: (...args: unknown[]) => mockTranscribe(...args),
    release: () => {},
  },
}));

type Recording = typeof import('../recording');

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) await flush();
  expect(condition()).toBe(true);
}

/** A promise the test settles, recording when it was called and when it settled. */
function held<T>(order: string[], label: string): { run: () => Promise<T>; settle: (value: T) => void } {
  let settle: (value: T) => void = () => {};
  return {
    run: () =>
      new Promise<T>((resolve) => {
        order.push(label);
        settle = (value) => {
          order.push(`${label} settled`);
          resolve(value);
        };
      }),
    settle: (value) => settle(value),
  };
}

function callbacks(): jest.Mocked<TranscriptionCallbacks> {
  return {
    onPending: jest.fn(),
    onTranscribed: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onTranscribed']>>(async () => {}),
    onFailed: jest.fn(),
    onOffline: jest.fn(),
    onAudioUploaded: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onAudioUploaded']>>(async () => {}),
    onAlreadySubmitted: jest.fn<Promise<void>, [jobId: string]>(async () => {}),
    currentUid: jest.fn(() => 'u1'),
  };
}

/**
 * A fresh recording.ts whose one persisted take already failed once: its card is on failed, where
 * Retry and Discard are, and its WAV and record are kept. `durationSec` picks the path the retry
 * takes (180 s and over upload the audio instead of transcribing it here).
 */
async function failedTake(durationSec: number): Promise<{ rec: Recording; cb: jest.Mocked<TranscriptionCallbacks> }> {
  mockStore.set(
    QUEUE_KEY,
    JSON.stringify([{ jobId: '1', wavUri: WAV, durationSec, promptId: null, createdAt: 1000, uid: 'u1' }]),
  );
  mockTranscribe.mockRejectedValueOnce(new Error('bad audio'));
  mockCreateUploadUrl.mockRejectedValueOnce(new Error('bad audio'));
  let rec!: Recording;
  jest.isolateModules(() => {
    rec = require('../recording');
  });
  const cb = callbacks();
  rec.configureTranscription(cb);
  await until(() => cb.onFailed.mock.calls.length === 1);
  return { rec, cb };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockStore.clear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockSetItem.mockImplementation(async (key: string, value: string) => {
    mockStore.set(key, value);
  });
  mockDeleteAsync.mockResolvedValue(undefined);
  mockGetInfoAsync.mockResolvedValue({ exists: true, size: 44 });
  mockReadDirectoryAsync.mockResolvedValue(['recording-1.wav']);
  mockPrepare.mockResolvedValue(undefined);
  mockCreateUploadUrl.mockResolvedValue({ path: 'u1/1-1000.wav', signedUrl: 'https://storage.test/upload' });
  mockDeleteEntryAudio.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Retry, Discard and the transcription worker on one take', () => {
  // T1: Retry passed its first check and is writing the network-budget reset when the discard is
  // confirmed. It used to re-enqueue the job it read before the await and put the card back while
  // the discard deleted the take.
  it('does not re-enqueue a take whose discard was confirmed while Retry wrote its budget reset', async () => {
    const { rec, cb } = await failedTake(5);
    const order: string[] = [];
    const reset = held<void>(order, 'reset write');
    mockSetItem.mockImplementationOnce((key: string, value: string) =>
      reset.run().then(() => {
        mockStore.set(key, value);
      }),
    );

    const retrying = rec.retryTranscription('1');
    await until(() => order.includes('reset write'));
    const discarding = rec.discardTranscription('1');
    reset.settle();

    await expect(retrying).resolves.toBe('discarding');
    await expect(discarding).resolves.toBe('discarded');
    await flush();
    expect(cb.onPending).toHaveBeenCalledTimes(1); // the startup card only
    expect(mockTranscribe).toHaveBeenCalledTimes(1); // the failure before the Retry only
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  // T3: the Retry landed and the worker holds the take when the discard is confirmed. The discard
  // used to delete the WAV and record under it, and the worker went on to save the take.
  it('deletes nothing until the worker lets go, and never saves a take discarded mid-transcribe', async () => {
    const { rec, cb } = await failedTake(5);
    const order: string[] = [];
    const transcribe = held<string>(order, 'transcribe');
    mockTranscribe.mockImplementationOnce(() => transcribe.run());
    mockDeleteAsync.mockImplementation(async (uri: string) => {
      order.push(`delete ${uri}`);
    });

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('transcribe'));
    const discarding = rec.discardTranscription('1');
    // A session change in the same window must not queue the take again either.
    await rec.resumeTranscriptionForSession();
    await flush();
    expect(order).toEqual(['transcribe']);
    expect(cb.onPending).toHaveBeenCalledTimes(2); // startup, then the Retry

    transcribe.settle('words the user chose to discard');
    await expect(discarding).resolves.toBe('discarded');
    expect(order).toEqual(['transcribe', 'transcribe settled', `delete ${WAV}`]);
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    expect(cb.onFailed).toHaveBeenCalledTimes(1); // the discard settles the card, not the worker
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  // The long-take path. The object key is the same on every attempt of a job, so an earlier
  // attempt's admit may reference it: the worker lets go without deleting the upload.
  it('lets go of a take discarded mid-upload without admitting it or deleting the object', async () => {
    const { rec, cb } = await failedTake(600);
    const order: string[] = [];
    const upload = held<{ status: number }>(order, 'upload');
    mockUploadAsync.mockImplementationOnce(() => upload.run());

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('upload'));
    const discarding = rec.discardTranscription('1');
    await flush();
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    upload.settle({ status: 200 });
    await expect(discarding).resolves.toBe('discarded');
    expect(cb.onAudioUploaded).not.toHaveBeenCalled();
    expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV, { idempotent: true });
  });
});
