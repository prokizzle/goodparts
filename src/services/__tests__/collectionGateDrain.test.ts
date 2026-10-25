/**
 * GOO-918: the drain's collection gate covers every engine, not only the cloud one. On-device
 * (Whisper) text is still journal text that the save sends to our servers, so a take without the
 * owner's grant parks as consent-waiting exactly as a cloud take does, and resumes when one lands.
 * The save itself is a second gate (journalStore.addEntry), so a refusal there parks or defers the
 * take rather than failing it.
 */
import type { TranscriptionJob } from '../transcriptionQueue';
import type { TranscriptionCallbacks } from '../recording';

const mockConsent = jest.fn();
const mockListen = jest.fn();
const mockFlush = jest.fn();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true, size: 100 }),
  uploadAsync: jest.fn(),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ createEntryAudioUploadUrl: jest.fn(), deleteEntryAudio: jest.fn() }));
jest.mock('../transcriptionPreference', () => ({ hasCloudConsentForTake: (...a: unknown[]) => mockConsent(...a) }));
jest.mock('../consentLedger', () => ({ flushConsentOutbox: (...a: unknown[]) => mockFlush(...a) }));
jest.mock('../transcription/cloudAssemblyAI', () => ({ TranscribeOwnershipMismatchError: class extends Error {} }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn().mockResolvedValue({ isConnected: true }),
  addNetworkStateListener: (...a: unknown[]) => mockListen(...a),
}));

let drain: typeof import('../transcriptionDrain');
let runtime: typeof import('../transcriptionQueueRuntime')['queueRuntime'];
let callbacks: jest.Mocked<TranscriptionCallbacks>;
// From the same module registry as the drain (resetModules below), so the drain's instanceof holds.
let CollectionGrantRequiredError: typeof import('../collectionGrant').CollectionGrantRequiredError;
const whisper = {
  id: 'whisperOnDevice' as const,
  prepare: jest.fn(),
  transcribe: jest.fn(),
  isReady: jest.fn(),
  release: jest.fn(),
};
const job: TranscriptionJob = { jobId: '1', uid: 'u1', createdAt: 100, durationSec: 10, promptId: null, wavUri: 'take.wav' };

function queue(patch: Partial<TranscriptionJob> = {}): void {
  const queued = { ...job, ...patch };
  runtime.queueState = { activeId: null, queue: [queued] };
  runtime.persistedJobs = [queued];
}

async function run(): Promise<void> {
  drain.setActiveTranscriberResolver(() => whisper);
  await drain.drainTranscriptions();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.resetModules();
  runtime = require('../transcriptionQueueRuntime').queueRuntime;
  drain = require('../transcriptionDrain');
  ({ CollectionGrantRequiredError } = require('../collectionGrant'));
  callbacks = {
    currentUid: jest.fn(() => 'u1'),
    onPending: jest.fn(),
    onFailed: jest.fn(),
    onOffline: jest.fn(), onPaused: jest.fn(),
    onTranscribed: jest.fn().mockResolvedValue(undefined),
    onAudioUploaded: jest.fn().mockResolvedValue(undefined),
    onAlreadySubmitted: jest.fn().mockResolvedValue(undefined),
  };
  runtime.transcriptionCallbacks = callbacks;
  whisper.prepare.mockResolvedValue(undefined);
  whisper.transcribe.mockResolvedValue('I feel sad today, again');
  mockConsent.mockResolvedValue(true);
  mockListen.mockReturnValue({ remove: jest.fn() });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('parks an on-device take with no grant before transcribing or sending anything', async () => {
  queue();
  mockConsent.mockResolvedValue(false);
  await run();
  expect(mockConsent).toHaveBeenCalledWith(expect.objectContaining({ jobId: '1', uid: 'u1' }), expect.any(Function));
  expect(whisper.transcribe).not.toHaveBeenCalled();
  expect(callbacks.onTranscribed).not.toHaveBeenCalled();
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(callbacks.onPending).toHaveBeenLastCalledWith('1', 10, null, 100, 'consent', null);
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('sends an on-device take under a grant, naming the merged-from account for the save', async () => {
  queue({ mergedFrom: 'anon' });
  await run();
  expect(mockFlush).toHaveBeenCalledWith('u1');
  expect(callbacks.onTranscribed).toHaveBeenCalledWith(
    'I feel sad today, again', 10, null, '1', expect.any(String), null, 'u1', null, 'anon', 'device_whisper',
  );
});

it('defers an on-device take while the withdrawal authority is unreadable', async () => {
  queue();
  mockConsent.mockImplementation(async (_take: unknown, onAuthorityFailure: () => void) => {
    onAuthorityFailure();
    return false;
  });
  await run();
  expect(whisper.transcribe).not.toHaveBeenCalled();
  expect(callbacks.onOffline).toHaveBeenCalledWith('1');
  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(runtime.queueState.queue).toHaveLength(1);
});

it('parks, not fails, a take whose save the store refused for a missing grant', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValue(new CollectionGrantRequiredError('missing'));
  await run();
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(callbacks.onPending).toHaveBeenLastCalledWith('1', 10, null, 100, 'consent', null);
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('defers, not fails, a take whose save could not check the grant', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValue(new CollectionGrantRequiredError('unknown'));
  await run();
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(callbacks.onOffline).toHaveBeenCalledWith('1');
  expect(mockListen).toHaveBeenCalled();
  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(runtime.queueState.queue).toHaveLength(1);
});

it('drops a refused take quietly when it was discarded meanwhile', async () => {
  queue();
  callbacks.onTranscribed.mockImplementation(async () => {
    runtime.discardsInFlight = new Map([['1', Promise.resolve('discarded' as never)]]);
    throw new CollectionGrantRequiredError('missing');
  });
  await run();
  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
});

it('leaves a refused take to its owner when the session moved during the save', async () => {
  queue();
  callbacks.onTranscribed.mockImplementation(async () => {
    callbacks.currentUid.mockReturnValue('u2');
    throw new CollectionGrantRequiredError('missing');
  });
  await run();
  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

describe('a save that cannot check the grant while the gate can (review finding)', () => {
  async function wakeRepeatedly(times: number): Promise<void> {
    for (let i = 0; i < times; i += 1) await jest.advanceTimersByTimeAsync(60_000);
  }

  it('transcribes once and stops waking after the cap, instead of re-transcribing every cycle', async () => {
    queue();
    callbacks.onTranscribed.mockRejectedValue(new CollectionGrantRequiredError('unknown'));
    await run();
    await wakeRepeatedly(6);
    // The gate's read keeps succeeding, so only the save side is down: the transcript already
    // produced is reused, and the wake budget is not refilled by the gate.
    expect(whisper.transcribe).toHaveBeenCalledTimes(1);
    expect(callbacks.onTranscribed.mock.calls.length).toBeLessThanOrEqual(3);
    expect(callbacks.onTranscribed.mock.calls.every((c) => c[0] === 'I feel sad today, again')).toBe(true);
    expect(callbacks.onFailed).not.toHaveBeenCalled();
    expect(runtime.queueState.queue).toHaveLength(1);
  });

  it('saves the held transcript without transcribing again once the save can check the grant', async () => {
    queue();
    callbacks.onTranscribed.mockRejectedValueOnce(new CollectionGrantRequiredError('unknown'));
    await run();
    await wakeRepeatedly(1);
    expect(whisper.transcribe).toHaveBeenCalledTimes(1);
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(2);
    expect(callbacks.onTranscribed).toHaveBeenLastCalledWith(
      // The retry reports the transcriber that produced the held text (GOO-596).
      'I feel sad today, again', 10, null, '1', expect.any(String), null, 'u1', null, undefined, 'device_whisper',
    );
    expect(runtime.heldTranscripts.has('1')).toBe(false);
    expect(runtime.heldTranscriptRoutes.has('1')).toBe(false);
  });

  it('still re-checks the grant at the save for a held transcript: a missing grant parks it', async () => {
    queue();
    callbacks.onTranscribed
      .mockRejectedValueOnce(new CollectionGrantRequiredError('unknown'))
      .mockRejectedValueOnce(new CollectionGrantRequiredError('missing'));
    await run();
    await wakeRepeatedly(1);
    expect(whisper.transcribe).toHaveBeenCalledTimes(1);
    expect(runtime.consentWaiting.has('1')).toBe(true);
    expect(callbacks.onPending).toHaveBeenLastCalledWith('1', 10, null, 100, 'consent', null);
  });
});

it('drops a held transcript when the save fails for any other reason', async () => {
  queue();
  callbacks.onTranscribed
    .mockRejectedValueOnce(new CollectionGrantRequiredError('unknown'))
    .mockRejectedValueOnce(new Error('boom'));
  await run();
  expect(runtime.heldTranscripts.has('1')).toBe(true);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(runtime.heldTranscripts.has('1')).toBe(false);
});

it('drops a held transcript when its take is discarded before the retry', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValueOnce(new CollectionGrantRequiredError('unknown'));
  await run();
  expect(runtime.heldTranscripts.has('1')).toBe(true);
  runtime.discardsInFlight = new Map([['1', Promise.resolve('discarded' as never)]]);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(runtime.heldTranscripts.has('1')).toBe(false);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
});
