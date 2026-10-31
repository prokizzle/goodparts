/**
 * Re-owning queued takes after a proven account merge, driven through recording.ts itself (GOO-526).
 *
 * The decisions are pure and pinned in mergedTakeOwners.test.ts and transcriptionQueue.test.ts.
 * These tests pin the wiring around them, which lives in recording.ts and is otherwise untested:
 * the merged-owner list's read-merge-write, the re-stamp of both queue snapshots, the two resumes
 * that skip the job the worker holds, card ownership resolved through the list, and the stop path's
 * stamp. Only the native and network edges are mocked; the queue, persistence and drain run for
 * real, as in recordingDiscardRace.test.ts.
 */
import type { TranscriptionCallbacks } from '../recording';
import { DISCARD_STOPPED_MESSAGE } from '../transcriptionDiscard';

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const MERGED_OWNERS_KEY = 'goodparts.transcriptionQueue.mergedOwners.v1';
const wavFor = (jobId: string) => `file:///docs/whisper/recording-${jobId}.wav`;
const MERGE = { from: 'anon-a', to: 'perm-b' };

const mockStore = new Map<string, string>();
const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockDeleteAsync = jest.fn();
const mockGetInfoAsync = jest.fn();
const mockReadDirectoryAsync = jest.fn();
const mockPrepare = jest.fn();
const mockTranscribe = jest.fn();
const mockGetNetworkState = jest.fn();
const mockAddNetworkStateListener = jest.fn();
const mockPcmOn = jest.fn();
const mockCaptureMessage = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItem(key),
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
  makeDirectoryAsync: () => Promise.resolve(),
  uploadAsync: () => Promise.reject(new Error('no uploads in these tests')),
}));
// The stop path streams the WAV through a FileHandle; nothing here reads it back.
jest.mock('expo-file-system', () => ({
  File: function File() {
    return { create: () => {}, open: () => require('../../../test-support/fileHandle58').fileHandle58(() => {}) };
  },
  FileMode: { Truncate: 'truncate' },
}));
jest.mock('expo-audio', () => ({
  AudioModule: {
    getRecordingPermissionsAsync: () => Promise.resolve({ granted: true, canAskAgain: true }),
    requestRecordingPermissionsAsync: () => Promise.resolve({ granted: true }),
  },
  setAudioModeAsync: () => Promise.resolve(),
}));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake: () => Promise.resolve() }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: () => mockGetNetworkState(),
  addNetworkStateListener: (...args: unknown[]) => mockAddNetworkStateListener(...args),
}));
// Virtual: whisper.rn's package exports do not expose the root import recording.ts uses.
jest.mock('whisper.rn', () => ({ initWhisper: () => Promise.reject(new Error('not in tests')) }), { virtual: true });
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({
  __esModule: true,
  default: {
    init: () => Promise.resolve(),
    on: (...args: unknown[]) => mockPcmOn(...args),
    start: () => {},
    stop: () => Promise.resolve(),
  },
}));
jest.mock('@sentry/react-native', () => ({
  captureException: () => {},
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
  addBreadcrumb: () => {},
}));
jest.mock('../sentry', () => ({ addAppBreadcrumb: () => {} }));
jest.mock('../audioFocus', () => ({
  abandonRecordingFocus: () => {},
  requestRecordingFocus: () => 'unavailable',
  subscribeAudioFocusChange: () => () => {},
}));
jest.mock('../../supabase/journal', () => ({
  createEntryAudioUploadUrl: () => Promise.reject(new Error('no uploads in these tests')),
  deleteEntryAudio: () => Promise.resolve(),
}));
// The cloud engine, so the drain never touches whisper's model download.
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

interface StoredTake {
  jobId: string;
  wavUri: string;
  durationSec: number;
  promptId: null;
  createdAt: number;
  uid: string | null;
  submittedEntryId?: string;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) await flush();
  expect(condition()).toBe(true);
}

/** Enough turns for any drain a test does not expect to have run to its end. */
async function settleAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await flush();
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

function take(jobId: string, uid: string | null): StoredTake {
  return { jobId, wavUri: wavFor(jobId), durationSec: 5, promptId: null, createdAt: 1000, uid };
}

function seed(takes: StoredTake[], owners?: { from: string; to: string }[]): void {
  mockStore.set(QUEUE_KEY, JSON.stringify(takes));
  mockReadDirectoryAsync.mockResolvedValue(takes.map((t) => `recording-${t.jobId}.wav`));
  if (owners) mockStore.set(MERGED_OWNERS_KEY, JSON.stringify(owners));
}

function stored(key: string = QUEUE_KEY): unknown {
  return JSON.parse(mockStore.get(key) ?? 'null');
}

/** Every value written to the durable queue, parsed, in write order. */
function queueWrites(): StoredTake[][] {
  return mockSetItem.mock.calls
    .filter(([key]) => key === QUEUE_KEY)
    .map(([, value]) => JSON.parse(value as string) as StoredTake[]);
}

/** How many times the stored merge list was reported unreadable. */
function unreadableReports(): number {
  return mockCaptureMessage.mock.calls.filter(
    ([message]) => message === 'merged take owners unreadable',
  ).length;
}

/** Make the next write to `key` wait for the test, then land. Other writes go through. */
function holdNextWrite(key: string, write: { run: () => Promise<void> }): void {
  let armed = true;
  mockSetItem.mockImplementation(async (k: string, value: string) => {
    if (armed && k === key) {
      armed = false;
      await write.run();
    }
    mockStore.set(k, value);
  });
}

/** Make the next `count` writes to `key` fail. Other writes go through. */
function failWrites(key: string, count: number): void {
  let remaining = count;
  mockSetItem.mockImplementation(async (k: string, value: string) => {
    if (k === key && remaining > 0) {
      remaining -= 1;
      throw new Error('disk full');
    }
    mockStore.set(k, value);
  });
}

/** The account the callbacks report as live; tests move it to model a sign-in. */
let live: string | null = null;

function callbacks(): jest.Mocked<TranscriptionCallbacks> {
  return {
    onPending: jest.fn(),
    onTranscribed: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onTranscribed']>>(async () => {}),
    onFailed: jest.fn(),
    onOffline: jest.fn(), onPaused: jest.fn(),
    onAudioUploaded: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onAudioUploaded']>>(async () => {}),
    onAlreadySubmitted: jest.fn<Promise<void>, [jobId: string]>(async () => {}),
    currentUid: jest.fn(() => live),
  };
}

/** A fresh recording.ts, as on a launch, with its callbacks registered (which starts the sweep). */
function launch(
  before: (cb: jest.Mocked<TranscriptionCallbacks>, rec: Recording) => void = () => {},
): { rec: Recording; cb: jest.Mocked<TranscriptionCallbacks> } {
  let rec!: Recording;
  jest.isolateModules(() => {
    rec = require('../recording');
  });
  const cb = callbacks();
  before(cb, rec);
  rec.configureTranscription(cb);
  return { rec, cb };
}

/** The owner each `onTranscribed` call named to the server, by job. */
function savedAs(cb: jest.Mocked<TranscriptionCallbacks>): [string, string | null][] {
  return cb.onTranscribed.mock.calls.map((call) => [call[3], call[6]]);
}

/** Network state the drain's offline gate reads; `reconnect` fires the listener it registers. */
function offlineNetwork(): { reconnect: () => void } {
  let online = false;
  let listener: (state: { isConnected: boolean; isInternetReachable: boolean }) => void = () => {};
  mockGetNetworkState.mockImplementation(async () => ({ isConnected: online, isInternetReachable: online }));
  mockAddNetworkStateListener.mockImplementation((next: typeof listener) => {
    listener = next;
    return { remove: () => {} };
  });
  return {
    reconnect: () => {
      online = true;
      listener({ isConnected: true, isInternetReachable: true });
    },
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockStore.clear();
  live = null;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockGetItem.mockImplementation(async (key: string) => mockStore.get(key) ?? null);
  mockSetItem.mockImplementation(async (key: string, value: string) => {
    mockStore.set(key, value);
  });
  mockDeleteAsync.mockResolvedValue(undefined);
  mockGetInfoAsync.mockResolvedValue({ exists: true, size: 44 });
  mockReadDirectoryAsync.mockResolvedValue([]);
  mockPrepare.mockResolvedValue(undefined);
  mockTranscribe.mockResolvedValue('I feel sad today, again');
  mockGetNetworkState.mockResolvedValue({ isConnected: true, isInternetReachable: true });
  mockAddNetworkStateListener.mockReturnValue({ remove: () => {} });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a queued take after a proven merge', () => {
  it('is saved as the account it merged into, with its card back, and the merge is recorded', async () => {
    seed([take('1', 'anon-a')]);
    live = 'perm-b';
    const { rec, cb } = launch();
    await settleAll();
    // Before the merge is known, only a generic discard card is shown; no drain.
    expect(cb.onPending.mock.calls).toEqual([['1', 0, null, 1000, 'stranded']]);
    expect(mockTranscribe).not.toHaveBeenCalled();

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(true);
    await until(() => mockDeleteAsync.mock.calls.length === 1);

    expect(cb.onPending.mock.calls).toEqual([
      ['1', 0, null, 1000, 'stranded'],
      ['1', 5, null, 1000, 'transcribing', null],
    ]);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    expect(cb.onFailed).not.toHaveBeenCalled();
    expect(mockDeleteAsync).toHaveBeenCalledWith(wavFor('1'), { idempotent: true });
    expect(stored()).toEqual([]);
    expect(stored(MERGED_OWNERS_KEY)).toEqual([MERGE]);
  });

  it('moves only the merged account and gives other accounts discard-only cards', async () => {
    seed([take('1', 'anon-a'), take('2', 'other-c'), take('3', 'anon-z')]);
    live = 'perm-b';
    const { rec, cb } = launch();
    await settleAll();

    cb.onPending.mockClear();
    await rec.adoptMergedTakes(MERGE);
    await until(() => cb.onTranscribed.mock.calls.length === 1);
    await settleAll();

    expect(mockTranscribe.mock.calls.map(([uri]) => uri)).toEqual([wavFor('1')]);
    expect(cb.onPending.mock.calls).toEqual(expect.arrayContaining([
      ['1', 5, null, 1000, 'transcribing', null],
      ['2', 0, null, 1000, 'stranded'],
      ['3', 0, null, 1000, 'stranded'],
    ]));
    expect(stored()).toEqual([take('2', 'other-c'), take('3', 'anon-z')]);
  });

  it('is counted once until it saves', async () => {
    seed([take('1', 'anon-a')]);
    live = 'perm-b';
    const order: string[] = [];
    const transcribe = held<string>(order, 'transcribe');
    mockTranscribe.mockImplementationOnce(() => transcribe.run());
    const { rec } = launch();
    await settleAll();

    await rec.adoptMergedTakes(MERGE);
    await until(() => order.includes('transcribe'));
    await expect(rec.pendingTakeCount()).resolves.toBe(1);

    transcribe.settle('I feel sad today, again');
    await until(() => mockDeleteAsync.mock.calls.length === 1);
    await expect(rec.pendingTakeCount()).resolves.toBe(0);
  });

  // GOO-1040: claim_anonymous_data moved the anonymous account's entries, a stamped one included,
  // and the anonymous account is never current again, so its owed cancels go with the takes.
  it('moves the merged account’s owed entry delete cancels to the account it merged into', async () => {
    seed([]);
    live = 'perm-b';
    let rec!: Recording;
    let owed!: typeof import('../entryDeleteOwedCancels');
    jest.isolateModules(() => {
      rec = require('../recording');
      owed = require('../entryDeleteOwedCancels');
    });
    rec.configureTranscription(callbacks());
    owed.oweEntryDeleteCancel('anon-a', 'entry-1');
    owed.oweEntryDeleteCancel('other-c', 'entry-2');

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(true);
    await settleAll();

    expect(owed.owedEntryDeleteCancels('anon-a')).toEqual([]);
    expect(owed.owedEntryDeleteCancels('perm-b')).toEqual(['entry-1']);
    expect(owed.owedEntryDeleteCancels('other-c')).toEqual(['entry-2']);
  });

  it('is re-owned on the next launch from the recorded merge alone', async () => {
    seed([take('1', 'anon-a')], [MERGE]);
    live = 'perm-b';
    const { cb } = launch();

    await until(() => mockDeleteAsync.mock.calls.length === 1);
    expect(cb.onPending.mock.calls.map(([jobId]) => jobId)).toEqual(['1']);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    expect(stored()).toEqual([]);
  });

  it('still saves in this process when the re-stamp cannot be written, and the merge is recorded', async () => {
    seed([take('1', 'anon-a')]);
    live = 'perm-b';
    const { rec, cb } = launch();
    await settleAll();
    failWrites(QUEUE_KEY, 1);

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(true);
    await until(() => mockDeleteAsync.mock.calls.length === 1);

    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    expect(stored()).toEqual([]);
    expect(stored(MERGED_OWNERS_KEY)).toEqual([MERGE]);
  });

  it('writes no merge list over one it could not read, and still saves the take here', async () => {
    seed([take('1', 'anon-a')], [{ from: 'anon-old', to: 'perm-old' }]);
    live = 'perm-b';
    const { rec, cb } = launch();
    await settleAll();
    mockGetItem.mockImplementation(async (key: string) => {
      if (key === MERGED_OWNERS_KEY) throw new Error('storage unavailable');
      return mockStore.get(key) ?? null;
    });

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(false);
    await until(() => mockDeleteAsync.mock.calls.length === 1);

    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    expect(mockSetItem.mock.calls.filter(([key]) => key === MERGED_OWNERS_KEY)).toEqual([]);
    expect(stored(MERGED_OWNERS_KEY)).toEqual([{ from: 'anon-old', to: 'perm-old' }]);
  });

  it('keeps the re-stamped queue when the merge list write fails, and a later proof records it', async () => {
    seed([take('1', 'anon-a')]);
    live = 'perm-b';
    const order: string[] = [];
    const transcribe = held<string>(order, 'transcribe');
    mockTranscribe.mockImplementationOnce(() => transcribe.run());
    const { rec, cb } = launch();
    await settleAll();
    failWrites(MERGED_OWNERS_KEY, 1);

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(false);
    await until(() => order.includes('transcribe'));
    // The queue itself carries the new owner, so a relaunch now would drain it without the list.
    expect(stored()).toEqual([{ ...take('1', 'perm-b'), mergedFrom: MERGE.from }]);
    expect(stored(MERGED_OWNERS_KEY)).toBeNull();

    // A repeat of the same proof (a spent claim_not_found after the clear did not persist).
    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(true);
    expect(stored(MERGED_OWNERS_KEY)).toEqual([MERGE]);

    transcribe.settle('I feel sad today, again');
    await until(() => mockDeleteAsync.mock.calls.length === 1);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
  });

  it('replaces a stored merge list it cannot read as a list, and says so', async () => {
    seed([take('1', 'anon-a')]);
    mockStore.set(MERGED_OWNERS_KEY, '{bad');
    live = 'perm-b';
    const { rec, cb } = launch();
    await settleAll();

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(true);
    await until(() => mockDeleteAsync.mock.calls.length === 1);

    // Nothing in the old value can be recovered, and keeping it would refuse every later merge.
    // A failed READ is different, and writes nothing; see the test above.
    expect(stored(MERGED_OWNERS_KEY)).toEqual([MERGE]);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    // Once for the startup load, once for the read inside the write.
    expect(unreadableReports()).toBe(2);
  });

  // The sign-in safety count filters the durable queue by owner, resolving each take through the
  // merged-owner list. A launch that could not read that list holds an EMPTY one while the queue
  // itself reads fine, so a take already re-owned to the account signing in looks foreign, the
  // count comes back 0, and the switch that would strand it is waved through (GOO-591).
  it('cannot answer the pending-take count when the merge list could not be read', async () => {
    seed([take('1', 'anon-a')], [MERGE]);
    mockGetItem.mockImplementation(async (key: string) => {
      if (key === MERGED_OWNERS_KEY) throw new Error('storage unavailable');
      return mockStore.get(key) ?? null;
    });
    live = 'perm-b';
    const { rec } = launch();
    await settleAll();

    // Unknown, not zero: this device holds a take the recorded merge would have proven is ours.
    await expect(rec.pendingTakeCount()).resolves.toBeNull();
  });

  // One level down from the test above, and the hole the unreadable-list fix left open. The stored
  // value IS a JSON array, so nothing about it reads as corrupt; the single entry in it is missing
  // its `to` and is dropped. The list in memory then looks complete and empty, the take stamped
  // `anon-a` looks like another account's, and the count answers 0 — the same wave-through, from a
  // value the reader called readable (GOO-591).
  it('cannot answer the pending-take count when an entry of the merge list was dropped', async () => {
    seed([take('1', 'anon-a')]);
    mockStore.set(MERGED_OWNERS_KEY, JSON.stringify([{ from: MERGE.from }]));
    live = 'perm-b';
    const { rec } = launch();
    await settleAll();

    await expect(rec.pendingTakeCount()).resolves.toBeNull();
    expect(unreadableReports()).toBe(1);
  });

  // The same launch with the list readable: the merge resolves, the take is counted as this
  // account's, and the answer is a number — so the null above is the unreadable list itself.
  it('counts a proven-merged take once the merge list reads', async () => {
    seed([take('1', 'anon-a')], [MERGE]);
    live = 'perm-b';
    const order: string[] = [];
    const transcribe = held<string>(order, 'transcribe');
    mockTranscribe.mockImplementationOnce(() => transcribe.run());
    const { rec } = launch();
    await until(() => order.includes('transcribe'));

    await expect(rec.pendingTakeCount()).resolves.toBe(1);

    transcribe.settle('I feel sad today, again');
    await until(() => mockDeleteAsync.mock.calls.length === 1);
  });

  // The bootstrap redeem runs early: a merge can be proven before the sweep has read the queue,
  // when nothing is yet known to be referenced and the list's load is still in flight.
  it('records a merge proven before the startup sweep has read the queue', async () => {
    seed([take('1', 'anon-a')]);
    live = 'perm-b';
    const { rec, cb } = launch();

    await expect(rec.adoptMergedTakes(MERGE)).resolves.toBe(true);
    await until(() => mockDeleteAsync.mock.calls.length === 1);

    expect(stored(MERGED_OWNERS_KEY)).toEqual([MERGE]);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
  });
});

describe('a merge landing while the worker is busy', () => {
  // The worker took the take under the anonymous account, the sign-in switched accounts during the
  // transcribe, and the merge landed before it returned. Its copy still names the anonymous owner.
  it('parks the stale copy the worker holds, then saves the re-owned take once, as the new account', async () => {
    seed([take('1', 'anon-a')]);
    live = 'anon-a';
    const order: string[] = [];
    const transcribe = held<string>(order, 'transcribe');
    mockTranscribe.mockImplementationOnce(() => transcribe.run());
    const { rec, cb } = launch();
    await until(() => order.includes('transcribe'));

    live = 'perm-b';
    await rec.adoptMergedTakes(MERGE);
    await settleAll();
    // The resume after the re-stamp gives the held take its card back under the account it merged
    // into — the user is watching it transcribe — without queueing it again behind the worker.
    expect(cb.onPending.mock.calls.map(([jobId]) => jobId)).toEqual(['1', '1']);
    expect(mockTranscribe).toHaveBeenCalledTimes(1);

    // The provider clears every card on the uid change and resumes; that resume replays it too,
    // rather than leaving the take invisible until the worker lets go.
    await rec.resumeTranscriptionForSession();
    await settleAll();
    expect(cb.onPending).toHaveBeenCalledTimes(3);
    expect(mockTranscribe).toHaveBeenCalledTimes(1);

    transcribe.settle('I feel sad today, again');
    await until(() => cb.onTranscribed.mock.calls.length === 1);
    await settleAll();

    // The held copy parked at its save guard; the resume after the worker let go queued it again.
    expect(mockTranscribe).toHaveBeenCalledTimes(2);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    expect(cb.onFailed).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  // The worker has saved take 1 and taken it out of the runtime queue, but its removal from the
  // durable set waits behind a write already on the chain. A resume in that window found take 1
  // still on disk and queued it again, which saved it twice.
  it('does not queue again a take the worker has saved but not yet removed', async () => {
    seed([take('1', 'perm-b'), take('2', 'anon-a')]);
    live = 'perm-b';
    const order: string[] = [];
    const save = held<void>(order, 'save');
    const restampWrite = held<void>(order, 'restamp write');
    const { rec, cb } = launch((callbacksForLaunch) => {
      callbacksForLaunch.onTranscribed.mockImplementationOnce(() => save.run());
    });
    await until(() => order.includes('save'));

    holdNextWrite(QUEUE_KEY, restampWrite);
    const adopting = rec.adoptMergedTakes(MERGE);
    await until(() => order.includes('restamp write'));
    // Behind the held re-stamp write, like the provider's resume on a uid change.
    const resuming = rec.resumeTranscriptionForSession();
    await settleAll();
    save.settle();
    await settleAll(); // take 1 leaves the runtime queue; its removal queues behind the resume
    restampWrite.settle();
    await resuming;
    await adopting;
    await until(() => cb.onTranscribed.mock.calls.length === 2);
    await settleAll();

    expect(mockTranscribe.mock.calls.map(([uri]) => uri)).toEqual([wavFor('1'), wavFor('2')]);
    expect(savedAs(cb)).toEqual([['1', 'perm-b'], ['2', 'perm-b']]);
    expect(cb.onFailed).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  // A take deferred offline stays in the runtime queue, where a resume's enqueue keeps the copy
  // already there. Unless that copy is re-stamped too, the drain parks it on reconnect.
  it('re-stamps a take waiting offline in the runtime queue, which then saves on reconnect', async () => {
    seed([take('1', 'anon-a')]);
    live = 'anon-a';
    const network = offlineNetwork();
    const { rec, cb } = launch();
    await until(() => cb.onOffline.mock.calls.length === 1);

    live = 'perm-b';
    await rec.adoptMergedTakes(MERGE);
    await settleAll();
    expect(mockTranscribe).not.toHaveBeenCalled();

    network.reconnect();
    await until(() => cb.onTranscribed.mock.calls.length === 1);
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
  });

  it('leaves a take being discarded out of the resume, and a discard that kept it restores its card', async () => {
    seed([take('1', 'anon-a')]);
    live = 'anon-a';
    offlineNetwork();
    const { rec, cb } = launch();
    await until(() => cb.onOffline.mock.calls.length === 1);
    const order: string[] = [];
    const deletion = held<void>(order, 'delete');
    mockDeleteAsync.mockImplementationOnce(() =>
      deletion.run().then(() => {
        throw new Error('file busy');
      }),
    );

    // Confirmed under the anonymous account, so the discard captured that owner.
    const discarding = rec.discardTranscription('1');
    await until(() => order.includes('delete'));
    live = 'perm-b';
    await rec.adoptMergedTakes(MERGE);
    await settleAll();
    expect(cb.onPending).toHaveBeenCalledTimes(1); // startup only

    deletion.settle();
    await expect(discarding).resolves.toBe('audio-kept');
    expect(cb.onFailed).toHaveBeenCalledWith('1', DISCARD_STOPPED_MESSAGE);
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(stored()).toEqual([{ ...take('1', 'perm-b'), mergedFrom: MERGE.from }]);
  });
});

describe('queue writes around a merge', () => {
  // The resume's adoption write used to run outside the persist chain, so a submitted-mark that
  // landed during it was overwritten by the adoption's older snapshot.
  it('keeps a submitted mark that lands during the resume adoption write', async () => {
    seed([take('1', null), take('2', 'perm-b')]);
    live = 'perm-b';
    const order: string[] = [];
    const adoptionWrite = held<void>(order, 'adoption write');
    holdNextWrite(QUEUE_KEY, adoptionWrite);
    mockTranscribe.mockImplementation(() => new Promise(() => {}));
    const { rec } = launch();
    await until(() => order.includes('adoption write'));

    const marking = rec.markJobSubmitted('2', 'entry-2');
    await settleAll();
    adoptionWrite.settle();
    await marking;
    await settleAll();

    expect(stored()).toEqual([take('1', 'perm-b'), { ...take('2', 'perm-b'), submittedEntryId: 'entry-2' }]);
  });

  // At mint, before the switch: an ownerless take is the anonymous account's, and stays so if the
  // merge is not proven, instead of being adopted by whichever account is live next.
  it('stamps ownerless takes with the anonymous account, so a later account does not adopt them', async () => {
    seed([take('1', null), take('2', 'other-c')]);
    live = null;
    const { rec, cb } = launch();
    await settleAll();

    await rec.adoptOwnerlessTakesFor('anon-a');
    expect(stored()).toEqual([take('1', 'anon-a'), take('2', 'other-c')]);

    live = 'perm-b';
    cb.onPending.mockClear();
    await rec.resumeTranscriptionForSession();
    await settleAll();
    expect(cb.onPending.mock.calls).toEqual([
      ['1', 0, null, 1000, 'stranded'],
      ['2', 0, null, 1000, 'stranded'],
    ]);
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(stored()).toEqual([take('1', 'anon-a'), take('2', 'other-c')]);
  });

  // Recording started under the anonymous account and stopped after the merge: the start-time owner
  // is stamped through the merge list, so the take is the new account's from its first write.
  it('stamps a take stopped after the merge as the account it merged into', async () => {
    live = 'anon-a';
    let emit: (chunk: string) => void = () => {};
    mockPcmOn.mockImplementation((_event: string, listener: (chunk: string) => void) => {
      emit = listener;
      void Promise.resolve().then(() => listener('AAAAAAAA'));
      return { remove: () => {} };
    });
    const { rec, cb } = launch();
    await settleAll();
    const states: Record<string, unknown>[] = [];
    await rec.startRecording((state) => states.push(state));
    expect(states.some((state) => state.isRecording === true)).toBe(true);
    emit('AAAAAAAA');

    live = 'perm-b';
    await rec.adoptMergedTakes(MERGE);
    await rec.stopRecording((state) => states.push(state));
    await until(() => cb.onTranscribed.mock.calls.length === 1);

    const [jobId, ownerUid] = savedAs(cb)[0];
    expect(ownerUid).toBe('perm-b');
    expect(cb.onPending.mock.calls.map(([pendingId]) => pendingId)).toEqual([jobId]);
    // Its first write also names the account it was recorded under, whose consent covers it (GOO-654).
    expect(queueWrites()[0]).toEqual([expect.objectContaining({ jobId, uid: 'perm-b', mergedFrom: 'anon-a' })]);
  });

  // The stop stamped the take under the anonymous account, and the merge was proven while the
  // take's add was still queued behind another write on the persist chain.
  it('stamps a take whose merge is proven while its add waits on the persist chain', async () => {
    seed([take('2', 'other-c')]); // foreign, so nothing drains while the chain is held
    live = 'anon-a';
    let emit: (chunk: string) => void = () => {};
    mockPcmOn.mockImplementation((_event: string, listener: (chunk: string) => void) => {
      emit = listener;
      void Promise.resolve().then(() => listener('AAAAAAAA'));
      return { remove: () => {} };
    });
    const { rec, cb } = launch();
    await settleAll();
    await rec.startRecording(() => {});
    emit('AAAAAAAA');

    // An unrelated queue write holds the chain; the stop's add is queued behind it.
    const order: string[] = [];
    const firstWrite = held<void>(order, 'first write');
    holdNextWrite(QUEUE_KEY, firstWrite);
    const marking = rec.markJobSubmitted('2', 'entry-2');
    await until(() => order.includes('first write'));
    const stopping = rec.stopRecording(() => {});
    await settleAll();

    live = 'perm-b';
    const adopting = rec.adoptMergedTakes(MERGE);
    await settleAll();
    firstWrite.settle();
    await marking;
    await stopping;
    await adopting;
    await until(() => cb.onTranscribed.mock.calls.length === 1);

    // The add's own write — the second — already names the account the take merged into, so a kill
    // straight after it needs nothing from the merge list; and the runtime copy the stop queues
    // carries the same owner, so the drain saves it instead of parking it.
    expect(queueWrites()[1].map((job) => job.uid)).toEqual(['other-c', 'perm-b']);
    expect(savedAs(cb)[0][1]).toBe('perm-b');
    expect(stored()).toEqual([{ ...take('2', 'other-c'), submittedEntryId: 'entry-2' }]);
  });

  // At mint the take had no owner and was only on disk; the sweep had already hydrated a copy of
  // it into the runtime queue, where a resume's enqueue keeps whichever copy is already there.
  it('re-owns an ownerless take it stamped, in the runtime queue as well as on disk', async () => {
    seed([take('1', null)]);
    live = null;
    const { rec, cb } = launch();
    await settleAll();

    await rec.adoptOwnerlessTakesFor('anon-a');

    live = 'perm-b';
    await rec.adoptMergedTakes(MERGE);
    await until(() => cb.onTranscribed.mock.calls.length === 1);

    // A stamp that reached only the durable set would leave the drain parking an ownerless take,
    // with no second resume behind it.
    expect(savedAs(cb)).toEqual([['1', 'perm-b']]);
    expect(stored()).toEqual([]);
  });
});

describe('live microphone levels', () => {
  it('emits real PCM levels only for the active capture and still saves the take', async () => {
    live = 'anon-a';
    let emit: (chunk: string) => void = () => {};
    mockPcmOn.mockImplementation((_event: string, listener: (chunk: string) => void) => {
      emit = listener;
      return { remove: () => {} };
    });
    const { rec, cb } = launch();
    await settleAll();
    const onState = jest.fn();
    const starting = rec.startRecording(onState);
    await settleAll();
    emit('AEAAwA==');
    await starting;
    emit('AEAAwA=='); // +16384, -16384 in signed 16-bit little-endian PCM
    const levelUpdate = onState.mock.calls.at(-1)?.[0];
    // A broken UI consumer must never stop buffering or saving audio.
    onState.mockImplementationOnce(() => { throw new Error('UI failed'); });
    expect(() => emit('AAAAAAAA')).not.toThrow();
    await rec.stopRecording(onState);
    expect(levelUpdate).toEqual({ audioLevel: { level: expect.any(Number), at: expect.any(Number) } });
    expect(levelUpdate.audioLevel.level).toBeCloseTo(1, 2);
    const callsAfterStop = onState.mock.calls.length;
    emit('AEAAwA==');
    expect(onState).toHaveBeenCalledTimes(callsAfterStop);
    await until(() => cb.onTranscribed.mock.calls.length === 1);
  });
});
