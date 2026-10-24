/**
 * GOO-1020: with the server's collection_grant_gate switch on, the drain's gate waits for the
 * consent ledger to record the take's grant. The wait holds the drain's single-flight worker, so it
 * is bounded: a ledger request that never answers ends in `unknown` (the take deferred and kept),
 * the worker is released, and a Discard of that take is not held behind the ledger. Over the real
 * grant, ledger and preference modules, with storage and the RPCs mocked.
 */
import type { TranscriptionJob } from '../transcriptionQueue';
import type { TranscriptionCallbacks } from '../recording';
import { CLOUD_CONSENT_VERSION, serializeTranscriptionPreference } from '../transcriptionPreferenceState';

const mockGrantRpc = jest.fn();
const mockDeleteWav = jest.fn();
let mockDisk: string | null = null;
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  getInfoAsync: jest.fn().mockResolvedValue({ exists: true, size: 100 }),
  uploadAsync: jest.fn(),
  deleteAsync: (...a: unknown[]) => mockDeleteWav(...a),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => (key.includes('transcription') ? mockDisk : null)),
  setItem: jest.fn(async (key: string, value: string) => {
    if (key.includes('transcription')) mockDisk = value;
  }),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../killSwitches', () => ({ ...jest.requireActual('../killSwitches'), isFeatureOn: () => true }));
jest.mock('../../supabase/journal', () => ({
  createEntryAudioUploadUrl: jest.fn(),
  deleteEntryAudio: jest.fn(),
  activeProcessingWithdrawals: jest.fn().mockResolvedValue([]),
  grantConsentRpc: (...a: unknown[]) => mockGrantRpc(...a),
  ledgerFailureOf: () => 'transient',
}));
jest.mock('../transcription/cloudAssemblyAI', () => ({ TranscribeOwnershipMismatchError: class extends Error {} }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn().mockResolvedValue({ isConnected: true }),
  addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
}));

let drain: typeof import('../transcriptionDrain');
let controls: typeof import('../recordingQueueControls');
let runtime: typeof import('../transcriptionQueueRuntime')['queueRuntime'];
let callbacks: jest.Mocked<TranscriptionCallbacks>;
const whisper = { id: 'whisperOnDevice' as const, prepare: jest.fn(), transcribe: jest.fn(), isReady: jest.fn(), release: jest.fn() };
const job: TranscriptionJob = { jobId: '1', uid: 'u1', createdAt: 100, durationSec: 10, promptId: null, wavUri: 'take.wav' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.resetModules();
  // u1's grant, not yet recorded by the server ledger; the ledger request never answers.
  mockDisk = serializeTranscriptionPreference({
    choice: 'onDevice',
    cloudConsents: { u1: { at: 5, version: CLOUD_CONSENT_VERSION } },
    unboundCloudConsent: null,
  });
  mockGrantRpc.mockImplementation(() => new Promise(() => {}));
  mockDeleteWav.mockResolvedValue(undefined);
  runtime = require('../transcriptionQueueRuntime').queueRuntime;
  drain = require('../transcriptionDrain');
  controls = require('../recordingQueueControls');
  callbacks = {
    currentUid: jest.fn(() => 'u1'), onPending: jest.fn(), onFailed: jest.fn(), onOffline: jest.fn(), onPaused: jest.fn(),
    onTranscribed: jest.fn().mockResolvedValue(undefined), onAudioUploaded: jest.fn().mockResolvedValue(undefined),
    onAlreadySubmitted: jest.fn().mockResolvedValue(undefined),
  };
  runtime.transcriptionCallbacks = callbacks;
  runtime.queueState = { activeId: null, queue: [job] };
  runtime.persistedJobs = [job];
  whisper.prepare.mockResolvedValue(undefined);
  whisper.transcribe.mockResolvedValue('I feel sad today, again');
  drain.setActiveTranscriberResolver(() => whisper);
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

it('releases the worker at the deadline when the ledger never answers, keeping the take deferred', async () => {
  let drained = false;
  const running = drain.drainTranscriptions().then(() => { drained = true; });
  await jest.advanceTimersByTimeAsync(1_000);
  expect(drained).toBe(false); // still waiting on the ledger

  await jest.advanceTimersByTimeAsync(10_000);
  await running;

  expect(mockGrantRpc).toHaveBeenCalled();
  expect(whisper.transcribe).not.toHaveBeenCalled(); // nothing sent on an unrecorded grant
  expect(callbacks.onTranscribed).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1); // deferred, not failed or parked
  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.workerJob).toBeNull();
});

it('does not hold a Discard behind the stalled ledger', async () => {
  void drain.drainTranscriptions();
  await jest.advanceTimersByTimeAsync(1_000);

  let outcome: string | null = null;
  const discarding = controls.discardTranscription('1').then((result) => { outcome = result; });
  await jest.advanceTimersByTimeAsync(10_000);
  await discarding;

  expect(outcome).toBe('discarded');
  expect(mockDeleteWav).toHaveBeenCalled();
  expect(runtime.persistedJobs).toEqual([]);
  expect(whisper.transcribe).not.toHaveBeenCalled();
});

it('retries a take deferred on an unrecorded grant as soon as the ledger records it, after its wakes ran out', async () => {
  // Wired as the app wires it: every consent write that lands runs the drain's consent listener.
  const { onTranscriptionPreferenceLanded } = require('../transcriptionPreference') as typeof import('../transcriptionPreference');
  const stop = onTranscriptionPreferenceLanded(() => {
    void drain.resumeConsentWaitingTakes();
    drain.retryTakesOnRecordedGrant();
  });
  mockGrantRpc.mockRejectedValue(new Error('Network request failed')); // the ledger is unreachable

  await drain.drainTranscriptions();
  await jest.runAllTimersAsync(); // the two wakes (5 s, 20 s) find it unrecorded too

  expect(mockGrantRpc).toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0); // the wake budget is spent: nothing else would retry it
  expect(whisper.transcribe).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1);
  expect(runtime.consentWaiting.has('1')).toBe(false);

  // The ledger answers on the next outbox trigger (a foreground, a grant write) and records the grant.
  mockGrantRpc.mockResolvedValue({ revokedAt: null });
  await require('../consentLedger').flushConsentOutbox('u1');
  await jest.advanceTimersByTimeAsync(0);

  expect(whisper.transcribe).toHaveBeenCalledTimes(1);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  expect(runtime.persistedJobs).toEqual([]);
  stop();
});

it('wakes the drain once per newly recorded grant, not on every later consent write', async () => {
  const pref = require('../transcriptionPreference') as typeof import('../transcriptionPreference');
  const { markGrantRecorded } = require('../transcriptionPreferenceState') as typeof import('../transcriptionPreferenceState');
  await pref.loadTranscriptionPreference();
  // transcribeInFlight shows whether a kick started the drain; it is reset between looks.
  drain.retryTakesOnRecordedGrant();
  expect(runtime.transcribeInFlight).toBe(false); // unrecorded: no kick

  await pref.applyConsentLedgerUpdate((p) => markGrantRecorded(p, 'u1', 5));
  drain.retryTakesOnRecordedGrant();
  expect(runtime.transcribeInFlight).toBe(true); // newly recorded: the drain started
  await jest.runAllTimersAsync();

  runtime.queueState = { activeId: null, queue: [job] };
  runtime.transcribeInFlight = false;
  drain.retryTakesOnRecordedGrant();
  expect(runtime.transcribeInFlight).toBe(false); // already woken for this grant
});
