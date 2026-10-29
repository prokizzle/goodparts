/**
 * GOO-1051: the settle of a take whose entry this phone just confirmed deleted, against a Retry and
 * a session (merge) resume landing while it runs. Before the settle gate, either could queue the
 * take again between the WAV's delete and the record's; the worker then met a missing WAV and
 * replaced the card's entry-deleted line. Deterministic: the WAV delete is held open by a promise
 * the test settles, so the interleaving is the same on every run. Only the native and network
 * edges are mocked; the queue, persistence and drain run for real.
 */
import type { TranscriptionCallbacks } from '../recording';
import { add, fail, type PendingTranscription } from '../../store/pendingTranscriptions';

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const WAV = 'file:///docs/whisper/recording-1.wav';
const WAV_2 = 'file:///docs/whisper/recording-2.wav';
const TARGET = { path: 'u1/1-1000.wav', signedUrl: 'https://storage.test/upload' };
// Past every retry backoff, so a retry timer the worker scheduled has fired.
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
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake: () => {} }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: (...args: unknown[]) => mockAddNetworkStateListener(...args),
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
// Consent for the current disclosure is held; recordingConsentWait.test.ts covers the take without it.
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
type Settle = typeof import('../transcriptionDrain/entryDeletedTake')['settleTakeOfDeletedEntry'];
type Runtime = typeof import('../transcriptionQueueRuntime')['queueRuntime'];

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) await flush();
  expect(condition()).toBe(true);
}

/** Enough turns for any drain a test does not expect to have run to its end. */
async function settleAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await flush();
}

/** Real timers stay on the turns `flush` uses; the retry timer is advanced by hand. */
function fakeRetryTimers(): void {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask'] });
}

/** The shape classifyTranscriptionFailure reads as a network blip, so the worker retries it. */
function networkError(): Error {
  return Object.assign(new Error('Failed to send a request to the Edge Function'), { name: 'FunctionsFetchError' });
}

/** Make the NEXT durable write wait for the test, and then fail. */
function holdNextWriteThenFail(write: { run: () => Promise<void> }): void {
  mockSetItem.mockImplementationOnce(() =>
    write.run().then(() => {
      throw new Error('disk full');
    }),
  );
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
    onOffline: jest.fn(), onPaused: jest.fn(),
    onAudioUploaded: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onAudioUploaded']>>(async () => {}),
    onAlreadySubmitted: jest.fn<Promise<void>, [jobId: string]>(async () => {}),
    currentUid: jest.fn(() => 'u1'),
  };
}

/**
 * A fresh recording.ts whose one persisted take already failed once, as a take held as
 * 'entry_deleting' sits on its failed card, with the settle and the runtime from the same modules.
 */
async function failedTake(): Promise<{ rec: Recording; settle: Settle; runtime: Runtime; cb: jest.Mocked<TranscriptionCallbacks> }> {
  mockStore.set(
    QUEUE_KEY,
    JSON.stringify([{ jobId: '1', wavUri: WAV, durationSec: 5, promptId: null, createdAt: 1000, uid: 'u1' }]),
  );
  mockTranscribe.mockRejectedValueOnce(new Error('bad audio'));
  let rec!: Recording;
  let settle!: Settle;
  let runtime!: Runtime;
  jest.isolateModules(() => {
    rec = require('../recording');
    settle = require('../transcriptionDrain/entryDeletedTake').settleTakeOfDeletedEntry;
    runtime = require('../transcriptionQueueRuntime').queueRuntime;
  });
  const cb = callbacks();
  rec.configureTranscription(cb);
  await until(() => cb.onFailed.mock.calls.length === 1);
  return { rec, settle, runtime, cb };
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
  mockAddNetworkStateListener.mockReturnValue({ remove: () => {} });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the settle of a deleted entry\'s take, against a Retry and a resume (GOO-1051)', () => {
  it('leaves the take to the settle when Retry is tapped while its WAV is being deleted', async () => {
    const { rec, settle, runtime, cb } = await failedTake();
    const order: string[] = [];
    const wavDelete = held<void>(order, 'wav delete');
    mockDeleteAsync.mockImplementationOnce(() => wavDelete.run());

    const settling = settle('1');
    // The gate is up before the settle's first await returns control.
    expect(runtime.settlesInFlight.has('1')).toBe(true);
    await until(() => order.includes('wav delete'));

    await expect(rec.retryTranscription('1')).resolves.toBe('discarding');
    await flush();
    wavDelete.settle();

    await expect(settling).resolves.toBe(true);
    await settleAll();
    expect(mockTranscribe).toHaveBeenCalledTimes(1); // the failure before the settle only
    // The startup card, then the settle's own upsert of it beside its line.
    expect(cb.onPending).toHaveBeenCalledTimes(2);
    expect(cb.onFailed).toHaveBeenCalledTimes(2); // the first failure, then the entry-deleted line
    expect(cb.onFailed.mock.calls[1]?.[0]).toBe('1');
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
    expect(runtime.settlesInFlight.has('1')).toBe(false);
  });

  it('leaves the take to the settle when a session resume runs while its WAV is being deleted', async () => {
    const { rec, settle, cb } = await failedTake();
    const order: string[] = [];
    const wavDelete = held<void>(order, 'wav delete');
    mockDeleteAsync.mockImplementationOnce(() => wavDelete.run());

    const settling = settle('1');
    await until(() => order.includes('wav delete'));
    await rec.resumeTranscriptionForSession();
    await flush();
    expect(cb.onPending).toHaveBeenCalledTimes(1); // no second card from the resume
    wavDelete.settle();

    await expect(settling).resolves.toBe(true);
    await settleAll();
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
    expect(cb.onFailed).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  /**
   * The journal's cards, kept by the store's own reducers: onPending upserts, onFailed only flips a
   * card that is there. `clear` is what RecordingProvider does on every uid change.
   */
  function cardsFor(cb: jest.Mocked<TranscriptionCallbacks>): { cards: () => PendingTranscription[]; clear: () => void } {
    let cards: PendingTranscription[] = [];
    cb.onPending.mockImplementation((jobId, durationSec, promptId, createdAt, status = 'transcribing') => {
      cards = add(cards, { jobId, durationSec, promptId, createdAt, status });
    });
    cb.onFailed.mockImplementation((jobId, error) => {
      cards = fail(cards, jobId, error);
    });
    return { cards: () => cards, clear: () => { cards = []; } };
  }

  it.each([
    ['its cleanup succeeds: the card shows the entry-deleted line', false],
    ['its cleanup fails: the card is back with Retry and Discard over the take it kept', true],
  ])('gives the take its card back after a uid change clears it mid-settle, when %s (Copilot on #1245)', async (_label, recordWriteFails) => {
    const { rec, settle, cb } = await failedTake();
    const journal = cardsFor(cb);
    const order: string[] = [];
    const wavDelete = held<void>(order, 'wav delete');
    mockDeleteAsync.mockImplementationOnce(() => wavDelete.run());

    const settling = settle('1');
    await until(() => order.includes('wav delete'));
    // A merge changes the uid: the provider clears every card, then resumes. The settle holds the
    // take, so the resume neither queues it nor replays its card.
    journal.clear();
    await rec.resumeTranscriptionForSession();
    await flush();
    expect(journal.cards()).toEqual([]);
    if (recordWriteFails) mockSetItem.mockRejectedValueOnce(new Error('disk full'));
    wavDelete.settle();

    await expect(settling).resolves.toBe(!recordWriteFails);
    await settleAll();
    expect(journal.cards()).toEqual([expect.objectContaining({ jobId: '1', status: 'failed', error: expect.any(String) })]);
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
    const kept = JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null') as { jobId: string }[];
    expect(kept.map((job) => job.jobId)).toEqual(recordWriteFails ? ['1'] : []);
  });

  it('joins a second settle of the same take to the one running, deleting once', async () => {
    const { settle } = await failedTake();
    const order: string[] = [];
    const wavDelete = held<void>(order, 'wav delete');
    mockDeleteAsync.mockImplementationOnce(() => wavDelete.run());

    const first = settle('1');
    const second = settle('1');
    expect(second).toBe(first);
    await until(() => order.includes('wav delete'));
    wavDelete.settle();
    await expect(first).resolves.toBe(true);
    expect(mockDeleteAsync).toHaveBeenCalledTimes(1);
  });

  it('lets Retry run again once the settle has ended: the take is gone, so it reports missing', async () => {
    const { rec, settle } = await failedTake();
    await expect(settle('1')).resolves.toBe(true);
    await expect(rec.retryTranscription('1')).resolves.toBe('missing');
  });
});
