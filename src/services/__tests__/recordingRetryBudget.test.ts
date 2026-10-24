/**
 * The network retry budget still ends a take when no persist write lands (GOO-586).
 *
 * `persistNetworkAttempt` bumps `networkAttempts` in both snapshots and then writes. When the
 * write failed it used to revert the queue's copy too, so the drain's
 * `(job.networkAttempts ?? 0) + 1` computed 1 on every pass, `shouldRetryTranscription` stayed
 * true against `MAX_NETWORK_ATTEMPTS`, and the take re-armed a five-second timer indefinitely —
 * re-uploading on every tick for the life of the process, on a device whose storage was already
 * failing. The budget now survives in memory, so it runs out.
 *
 * Harness copied from recordingDiscardRace.test.ts: only the native and network edges are
 * mocked, while the queue, persistence and drain run for real. That matters here, because the
 * bug lived in the interaction between the persist rollback and the drain's counter, and a test
 * against either one alone would have passed.
 */
import type { TranscriptionCallbacks } from '../recording';
import { MAX_NETWORK_ATTEMPTS } from '../transcriptionRetryPolicy';

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const WAV = 'file:///docs/whisper/recording-1.wav';
// Over ASYNC_TRANSCRIPTION_THRESHOLD_SEC, so the take goes down the upload path where a
// network-shaped failure is reachable.
const LONG_TAKE_SEC = 600;
// Past every retry backoff, so a scheduled retry timer has come due.
const PAST_RETRY_BACKOFF_MS = 60_000;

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
const mockAddNetworkStateListener = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: (key: string, value: string) => mockSetItem(key, value),
  },
}));
// GOO-1019: the cloud_voice kill switch holds cloud takes until the switches are read (its
// fail-safe). These takes run with every switch on, as the server seeds them.
jest.mock('../killSwitches', () => ({ ...jest.requireActual('../killSwitches'), isFeatureOn: (key: string) => key !== 'collection_grant_gate' }));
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
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: () => Promise.resolve(),
  deactivateKeepAwake: () => {},
}));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: (...args: unknown[]) => mockAddNetworkStateListener(...args),
}));
jest.mock('whisper.rn', () => ({ initWhisper: () => Promise.reject(new Error('not in tests')) }), {
  virtual: true,
});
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
jest.mock('../transcriptionPreference', () => ({
  hasCloudConsentForTake: async () => true,
  onTranscriptionPreferenceLanded: () => () => {},
}));
jest.mock('../transcription/registry', () => ({ activeTranscriberId: () => 'cloudAssemblyAI' }));
jest.mock('../transcription/cloudAssemblyAI', () => {
  // recording.ts checks `instanceof TranscribeOwnershipMismatchError` against the class it
  // imports from this module; the mock exports its own so that check has something real to run
  // against instead of `instanceof undefined`.
  class TranscribeOwnershipMismatchError extends Error {}
  return {
    TranscribeOwnershipMismatchError,
    cloudAssemblyAITranscriber: {
      id: 'cloudAssemblyAI',
      isReady: () => Promise.resolve(true),
      prepare: (...args: unknown[]) => mockPrepare(...args),
      transcribe: (...args: unknown[]) => mockTranscribe(...args),
      release: () => {},
    },
  };
});

type Recording = typeof import('../recording');

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !condition(); i += 1) await flush();
  expect(condition()).toBe(true);
}

async function settleAll(): Promise<void> {
  for (let i = 0; i < 40; i += 1) await flush();
}

/** The shape classifyTranscriptionFailure reads as a network blip, so the worker retries it. */
function networkError(): Error {
  return Object.assign(new Error('Failed to send a request to the Edge Function'), {
    name: 'FunctionsFetchError',
  });
}

function callbacks(): jest.Mocked<TranscriptionCallbacks> {
  return {
    onPending: jest.fn(),
    onTranscribed: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onTranscribed']>>(
      async () => {},
    ),
    onFailed: jest.fn(),
    onOffline: jest.fn(), onPaused: jest.fn(),
    onAudioUploaded: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onAudioUploaded']>>(
      async () => {},
    ),
    onAlreadySubmitted: jest.fn<Promise<void>, [jobId: string]>(async () => {}),
    currentUid: jest.fn(() => 'u1'),
  };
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
  mockDeleteEntryAudio.mockResolvedValue(undefined);
  mockAddNetworkStateListener.mockReturnValue({ remove: () => {} });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('network retry budget when no persist write lands', () => {
  it('stops retrying after MAX_NETWORK_ATTEMPTS instead of re-arming forever', async () => {
    mockStore.set(
      QUEUE_KEY,
      JSON.stringify([
        { jobId: '1', wavUri: WAV, durationSec: LONG_TAKE_SEC, promptId: null, createdAt: 1000, uid: 'u1' },
      ]),
    );
    // Every upload attempt fails the way a blip does, so the budget is the only thing that can
    // end the loop.
    mockCreateUploadUrl.mockRejectedValue(networkError());
    // And every durable write fails, which is the condition under test: before the fix this is
    // what rolled the in-memory count back to zero on each pass.
    mockSetItem.mockRejectedValue(new Error('disk full'));

    jest.useFakeTimers({
      doNotFake: ['setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask'],
    });

    let rec!: Recording;
    jest.isolateModules(() => {
      rec = require('../recording');
    });
    const cb = callbacks();
    rec.configureTranscription(cb);

    // Drive the retry timer by hand for more passes than the budget allows. If the budget never
    // advances, the take keeps re-arming and onFailed is never called.
    for (let pass = 0; pass < MAX_NETWORK_ATTEMPTS + 3; pass += 1) {
      await settleAll();
      jest.advanceTimersByTime(PAST_RETRY_BACKOFF_MS);
    }
    await settleAll();

    // The take is handed to the user rather than retried forever.
    await until(() => cb.onFailed.mock.calls.length >= 1);

    // And the uploads stop. A further wait past the backoff adds no attempt.
    const attemptsAtGiveUp = mockCreateUploadUrl.mock.calls.length;
    jest.advanceTimersByTime(PAST_RETRY_BACKOFF_MS * 5);
    await settleAll();
    expect(mockCreateUploadUrl.mock.calls.length).toBe(attemptsAtGiveUp);

    // The budget is what ended it, so the attempts are bounded by it rather than by the loop
    // above. Without the fix this number grows with every pass.
    expect(attemptsAtGiveUp).toBeLessThanOrEqual(MAX_NETWORK_ATTEMPTS);
  });
});
