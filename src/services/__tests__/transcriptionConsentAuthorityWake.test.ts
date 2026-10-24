import type { TranscriptionJob } from '../transcriptionQueue';
import type { TranscriptionCallbacks } from '../recording';

// The drain defers a take whose WITHDRAWAL AUTHORITY could not be read and arms the reconnect
// listener. That listener fires only on a connectivity TRANSITION, and there are two reachable
// shapes of this failure where none ever arrives:
//
//   1. No native module. expo-network's ExpoNetwork was missing from a shipped build
//      (GOODPARTS-IOS-P, see services/expoNetwork.ts), and an OTA-vs-binary mismatch reproduces
//      it. loadNetwork() returns null, so registerReconnectDrain() arms nothing at all.
//   2. Online failure. The trigger is the Supabase authority read throwing, which is unrelated
//      to connectivity — the device stays nominally online and never transitions.
//
// Neither is permanent (the job stays in queueState and persistedJobs, so a new recording, a
// Retry or a relaunch re-checks it), but the wake the code reads as having does not exist. These
// tests pin that the take is WOKEN in both, by the listener-independent timer that
// handleTranscriptionFailure already arms alongside the listener for the same reason.
const mockInfo = jest.fn();
const mockUpload = jest.fn();
const mockDeleteWav = jest.fn();
const mockDeleteAudio = jest.fn();
const mockTarget = jest.fn();
const mockConsent = jest.fn();
const mockNetwork = jest.fn();
const mockListen = jest.fn();
const mockCapture = jest.fn();
let mockNetworkMissing = false;
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/', FileSystemUploadType: { BINARY_CONTENT: 0 }, getInfoAsync: (...a: unknown[]) => mockInfo(...a), uploadAsync: (...a: unknown[]) => mockUpload(...a), deleteAsync: (...a: unknown[]) => mockDeleteWav(...a) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: jest.fn().mockResolvedValue(undefined) }));
// GOO-1019: the cloud_voice kill switch holds cloud takes until the switches are read (its
// fail-safe). These takes run with every switch on, as the server seeds them.
jest.mock('../killSwitches', () => ({ ...jest.requireActual('../killSwitches'), isFeatureOn: (key: string) => key !== 'collection_grant_gate' }));
jest.mock('@sentry/react-native', () => ({ captureException: (...a: unknown[]) => mockCapture(...a), addBreadcrumb: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ createEntryAudioUploadUrl: (...a: unknown[]) => mockTarget(...a), deleteEntryAudio: (...a: unknown[]) => mockDeleteAudio(...a) }));
jest.mock('../transcriptionPreference', () => ({ hasCloudConsentForTake: (...a: unknown[]) => mockConsent(...a) }));
jest.mock('../transcription/cloudAssemblyAI', () => ({ TranscribeOwnershipMismatchError: class extends Error {} }));
jest.mock('expo-network', () => {
  if (mockNetworkMissing) throw new Error('native module missing');
  return {
    getNetworkStateAsync: (...a: unknown[]) => mockNetwork(...a),
    addNetworkStateListener: (...a: unknown[]) => mockListen(...a),
  };
});

let drain: typeof import('../transcriptionDrain');
let runtime: typeof import('../transcriptionQueueRuntime')['queueRuntime'];
let uid: string | null;
let callbacks: jest.Mocked<TranscriptionCallbacks>;
let engine: { id: 'cloudAssemblyAI' | 'whisperOnDevice'; prepare: jest.Mock; transcribe: jest.Mock; isReady: jest.Mock; release: jest.Mock };
const job: TranscriptionJob = { jobId: '1', uid: 'u1', createdAt: 100, durationSec: 10, promptId: null, wavUri: 'take.wav' };

function queue(patch: Partial<TranscriptionJob> = {}) {
  const j = { ...job, ...patch };
  runtime.queueState = { activeId: null, queue: [j] };
  runtime.persistedJobs = [j];
}

/** hasCloudConsentForTake reports an unreadable authority by calling back, then answering false. */
function authorityUnreadable(_take: unknown, onAuthorityFailure: () => void) {
  onAuthorityFailure();
  return Promise.resolve(false);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockNetworkMissing = false;
  jest.resetModules();
  runtime = require('../transcriptionQueueRuntime').queueRuntime;
  drain = require('../transcriptionDrain');
  uid = 'u1';
  callbacks = {
    currentUid: jest.fn(() => uid), onPending: jest.fn(), onFailed: jest.fn(), onOffline: jest.fn(), onPaused: jest.fn(),
    onTranscribed: jest.fn().mockResolvedValue(undefined), onAudioUploaded: jest.fn().mockResolvedValue(undefined),
    onAlreadySubmitted: jest.fn().mockResolvedValue(undefined),
  };
  runtime.transcriptionCallbacks = callbacks;
  engine = { id: 'cloudAssemblyAI', prepare: jest.fn().mockResolvedValue(undefined), transcribe: jest.fn().mockResolvedValue('I feel sad today, again'), isReady: jest.fn(), release: jest.fn() };
  mockInfo.mockReset().mockResolvedValue({ exists: true, size: 100 });
  mockUpload.mockReset().mockResolvedValue({ status: 200 });
  mockDeleteAudio.mockReset().mockResolvedValue(undefined);
  mockDeleteWav.mockReset().mockResolvedValue(undefined);
  mockTarget.mockReset().mockResolvedValue({ path: 'u1/take.wav', signedUrl: 'https://upload' });
  mockConsent.mockReset().mockResolvedValue(true);
  mockNetwork.mockReset().mockResolvedValue({ isConnected: true });
  mockListen.mockReset().mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

async function run() { drain.setActiveTranscriberResolver(() => engine); await drain.drainTranscriptions(); }

it('wakes a take the authority could not answer on a build with no ExpoNetwork native module', async () => {
  // network.ts:38 (`if (!Network) return;`) is the reachable half of the missing-module guard.
  mockNetworkMissing = true;
  queue();
  mockConsent.mockImplementationOnce(authorityUnreadable);

  await run();

  expect(mockListen).not.toHaveBeenCalled(); // nothing armed: there is no module to listen with
  expect(runtime.reconnectSub).toBeNull();
  expect(runtime.queueState.queue).toHaveLength(1); // deferred, not parked
  expect(callbacks.onTranscribed).not.toHaveBeenCalled();

  await jest.runAllTimersAsync();

  // Re-ran the CHECK — the gate is not bypassed, it is asked again — and the take went through.
  expect(mockConsent).toHaveBeenCalledTimes(2);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  expect(runtime.persistedJobs).toEqual([]);
});

it('wakes a take the authority could not answer while the device stays online', async () => {
  queue();
  mockNetwork.mockResolvedValue({ isConnected: true });
  mockConsent.mockImplementationOnce(authorityUnreadable);

  await run();

  expect(mockListen).toHaveBeenCalledTimes(1); // a listener IS armed here...
  expect(runtime.queueState.queue).toHaveLength(1);
  expect(callbacks.onOffline).toHaveBeenCalledWith('1');

  // ...and is deliberately never fired below: connectivity was never the problem, so no
  // transition ever arrives. The take still has to be woken.
  await jest.runAllTimersAsync();

  expect(mockConsent).toHaveBeenCalledTimes(2);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  expect(runtime.persistedJobs).toEqual([]);
});

it('stops waking after a bounded budget instead of polling an unreadable authority forever', async () => {
  queue();
  mockConsent.mockImplementation(authorityUnreadable);

  await run();
  await jest.runAllTimersAsync();

  expect(mockConsent).toHaveBeenCalledTimes(3); // the drain itself, then two wakes
  expect(jest.getTimerCount()).toBe(0);
  expect(runtime.retryTimer).toBeNull();
  // Spending the budget never resolves the take: it stays deferred and re-checkable, never
  // parked into consentWaiting (no consent write unblocks it) and never failed.
  expect(runtime.queueState.queue).toHaveLength(1);
  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('replaces rather than stacks the wake when a later drain defers the same take again', async () => {
  queue();
  mockConsent.mockImplementation(authorityUnreadable);

  await run();
  expect(jest.getTimerCount()).toBe(1);
  const first = runtime.retryTimer;

  await run(); // a second drain (a new recording, Retry, a resumed session) defers it again

  expect(jest.getTimerCount()).toBe(1); // one pending wake, not two
  expect(runtime.retryTimer).not.toBe(first);
});
