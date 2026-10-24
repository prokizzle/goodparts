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
  mockAddNetworkStateListener.mockReturnValue({ remove: () => {} });
});

afterEach(() => {
  jest.useRealTimers();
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

  // Copilot on PR #393: the gate before the long-take leg passed, and the discard was confirmed
  // while the upload URL was being minted. The worker used to start the upload anyway and only
  // looked at the gate once the audio had been sent.
  it('sends no audio for a take discarded while its upload target was minted', async () => {
    const { rec, cb } = await failedTake(600);
    const order: string[] = [];
    const mint = held<typeof TARGET>(order, 'mint');
    mockCreateUploadUrl.mockImplementationOnce(() => mint.run());
    mockUploadAsync.mockResolvedValue({ status: 200 });

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('mint'));
    const discarding = rec.discardTranscription('1');
    mint.settle(TARGET);

    await expect(discarding).resolves.toBe('discarded');
    expect(mockUploadAsync).not.toHaveBeenCalled();
    expect(cb.onAudioUploaded).not.toHaveBeenCalled();
    expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(cb.onFailed).toHaveBeenCalledTimes(1); // the failure before the Retry only
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  // The same gate, one await later: the size probe runs after the mint, and is the last await
  // before the upload. A gate read before the probe would still send a take discarded during it.
  it('sends no audio for a take discarded while its file size was probed', async () => {
    const { rec, cb } = await failedTake(600);
    const order: string[] = [];
    const probe = held<{ exists: boolean; size: number }>(order, 'probe');
    mockGetInfoAsync.mockImplementationOnce(() => probe.run());
    mockUploadAsync.mockResolvedValue({ status: 200 });

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('probe'));
    const discarding = rec.discardTranscription('1');
    probe.settle({ exists: true, size: 44 });

    await expect(discarding).resolves.toBe('discarded');
    expect(mockUploadAsync).not.toHaveBeenCalled();
    expect(cb.onAudioUploaded).not.toHaveBeenCalled();
    expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(cb.onFailed).toHaveBeenCalledTimes(1);
  });

  // The short cloud take sends its audio from inside the engine, after the engine's own awaits
  // (reading the file, the session). A discard confirmed during those used to be looked at only
  // once the engine had sent the audio and come back with a transcript.
  it('aborts the engine signal, so a take discarded before its audio leaves is not sent', async () => {
    const { rec, cb } = await failedTake(5);
    const order: string[] = [];
    const read = held<void>(order, 'read audio');
    mockTranscribe.mockImplementationOnce(async (_uri: string, opts: { signal?: AbortSignal }) => {
      await read.run();
      if (opts.signal?.aborted) throw new Error('cancelled before sending');
      order.push('send');
      return 'words the user chose to discard';
    });

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('read audio'));
    const discarding = rec.discardTranscription('1');
    read.settle();

    await expect(discarding).resolves.toBe('discarded');
    expect(order).toEqual(['read audio', 'read audio settled']);
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    // The discard settles the card: the engine's failure is not reported over it.
    expect(cb.onFailed).toHaveBeenCalledTimes(1);
  });

  // A cloud request already in flight has no timeout of its own (a stalled one on Android never
  // ends), and the discard waits for the worker to let go. The discard drops the request instead.
  it('drops an engine request in flight, so the discard does not wait for it to return', async () => {
    const { rec, cb } = await failedTake(5);
    const order: string[] = [];
    // Like fetch: never settles on its own, and rejects once its signal is aborted.
    mockTranscribe.mockImplementationOnce(
      (_uri: string, opts: { signal?: AbortSignal }) =>
        new Promise<string>((_resolve, reject) => {
          order.push('request');
          opts.signal?.addEventListener('abort', () => reject(new Error('The operation was aborted.')));
        }),
    );

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('request'));
    let outcome: string | undefined;
    void rec.discardTranscription('1').then((settled) => {
      outcome = settled;
    });

    await until(() => outcome !== undefined);
    expect(outcome).toBe('discarded');
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    expect(cb.onFailed).toHaveBeenCalledTimes(1); // the failure before the Retry only
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV, { idempotent: true });
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  // Copilot on PR #393: the attempt failed with a network error and the worker was writing the
  // attempt count when the discard was confirmed. That write failed, its rollback restored the
  // queue from before the discard, and the worker deferred the take back into it. After the
  // discard deleted the WAV and record, the retry timer drained the take again.
  it('leaves no queued job behind when a discard lands during a network-attempt write that fails', async () => {
    const { rec, cb } = await failedTake(5);
    fakeRetryTimers();
    const order: string[] = [];
    const attemptWrite = held<void>(order, 'attempt write');
    mockTranscribe.mockImplementationOnce(async () => {
      holdNextWriteThenFail(attemptWrite);
      throw networkError();
    });

    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await until(() => order.includes('attempt write'));
    const discarding = rec.discardTranscription('1');
    attemptWrite.settle();
    await expect(discarding).resolves.toBe('discarded');
    // Before the clock moves: the worker let go of the take instead of deferring it, so it
    // scheduled no retry and waits for no reconnect. (The rollback alone keeps the queue empty.)
    expect(jest.getTimerCount()).toBe(0);
    expect(mockAddNetworkStateListener).not.toHaveBeenCalled();

    jest.advanceTimersByTime(PAST_RETRY_BACKOFF_MS);
    await settleAll();
    expect(jest.getTimerCount()).toBe(0);
    expect(mockTranscribe).toHaveBeenCalledTimes(2); // the failure before the Retry, then the blip
    expect(cb.onFailed).toHaveBeenCalledTimes(1);
    expect(cb.onPending).toHaveBeenCalledTimes(2); // startup, then the Retry
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  // The same rollback, on a different take: the worker retrying one take, a discard confirmed on
  // another take waiting behind it. The gate cannot see this one (the worker does not hold it),
  // so the rollback itself must not put the discarded take back.
  it('does not restore a different take discarded during a failed network-attempt write', async () => {
    const take = (jobId: string) => ({ jobId, wavUri: '', durationSec: 5, promptId: null, createdAt: 1000, uid: 'u1' });
    mockStore.set(QUEUE_KEY, JSON.stringify([take('1'), take('2')]));
    mockReadDirectoryAsync.mockResolvedValue(['recording-1.wav', 'recording-2.wav']);
    fakeRetryTimers();
    const order: string[] = [];
    const attemptWrite = held<void>(order, 'attempt write');
    mockTranscribe.mockImplementationOnce(async () => {
      holdNextWriteThenFail(attemptWrite);
      throw networkError();
    });
    mockTranscribe.mockResolvedValue('I feel sad today, again');
    let rec!: Recording;
    jest.isolateModules(() => {
      rec = require('../recording');
    });
    const cb = callbacks();
    rec.configureTranscription(cb);

    await until(() => order.includes('attempt write'));
    const discarding = rec.discardTranscription('2');
    attemptWrite.settle();
    await expect(discarding).resolves.toBe('discarded');

    jest.advanceTimersByTime(PAST_RETRY_BACKOFF_MS);
    await until(() => cb.onTranscribed.mock.calls.length > 0);
    await settleAll();
    expect(mockTranscribe.mock.calls.map(([uri]) => uri)).toEqual([WAV, WAV]);
    expect(cb.onTranscribed.mock.calls.map((call) => call[3])).toEqual(['1']);
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV_2, { idempotent: true });
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });

  // The other rollback of the same shape: the save path stamps the entry id on take 1
  // (markJobSubmitted), a discard of take 2 lands during that write, and the write fails.
  // Restoring the whole queue from before the write put take 2 back, and the drain transcribed it.
  it('does not restore a different take discarded during a failed submitted-mark write', async () => {
    const take = (jobId: string) => ({ jobId, wavUri: '', durationSec: 5, promptId: null, createdAt: 1000, uid: 'u1' });
    mockStore.set(QUEUE_KEY, JSON.stringify([take('1'), take('2')]));
    mockReadDirectoryAsync.mockResolvedValue(['recording-1.wav', 'recording-2.wav']);
    mockTranscribe.mockResolvedValue('I feel sad today, again');
    const order: string[] = [];
    const markWrite = held<void>(order, 'mark write');
    let rec!: Recording;
    jest.isolateModules(() => {
      rec = require('../recording');
    });
    const cb = callbacks();
    cb.onTranscribed.mockImplementationOnce(async (_text, _duration, _promptId, jobId) => {
      holdNextWriteThenFail(markWrite);
      await rec.markJobSubmitted(jobId, 'entry-1');
    });
    rec.configureTranscription(cb);

    await until(() => order.includes('mark write'));
    const discarding = rec.discardTranscription('2');
    markWrite.settle();
    await expect(discarding).resolves.toBe('discarded');

    await settleAll();
    expect(mockTranscribe.mock.calls.map(([uri]) => uri)).toEqual([WAV]);
    expect(cb.onTranscribed.mock.calls.map((call) => call[3])).toEqual(['1']);
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV_2, { idempotent: true });
    expect(JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null')).toEqual([]);
  });
});
