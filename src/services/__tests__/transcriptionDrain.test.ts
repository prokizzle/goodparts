import { fromPostgrestError } from '../../utils/errors';
import { DAILY_LIMIT_MESSAGE, STORE_TRIAL_SAVE_GATE_MESSAGE } from '../recordingFlowMessages';
import type { TranscriptionJob } from '../transcriptionQueue';
import type { TranscriptionCallbacks } from '../recording';
import { LETTER_COPY } from '../../components/letter/letterCopy';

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
let mockDeleteCopyReviewed = true;
let mockNetworkListenerMissing = false;
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/', FileSystemUploadType: { BINARY_CONTENT: 0 }, getInfoAsync: (...a: unknown[]) => mockInfo(...a), uploadAsync: (...a: unknown[]) => mockUpload(...a), deleteAsync: (...a: unknown[]) => mockDeleteWav(...a) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: jest.fn().mockResolvedValue(undefined) }));
// GOO-1019: the cloud_voice kill switch holds cloud takes until the switches are read (its
// fail-safe). These takes run with every switch on, as the server seeds them.
jest.mock('../killSwitches', () => ({ ...jest.requireActual('../killSwitches'), isFeatureOn: (key: string) => key !== 'collection_grant_gate' }));
jest.mock('@sentry/react-native', () => ({ captureException: (...a: unknown[]) => mockCapture(...a), addBreadcrumb: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ createEntryAudioUploadUrl: (...a: unknown[]) => mockTarget(...a), deleteEntryAudio: (...a: unknown[]) => mockDeleteAudio(...a) }));
jest.mock('../transcriptionPreference', () => ({ hasCloudConsentForTake: (...a: unknown[]) => mockConsent(...a) }));
jest.mock('../transcription/cloudAssemblyAI', () => ({ TranscribeOwnershipMismatchError: class extends Error {} }));
jest.mock('../../components/journal/deleteEntryCopy', () => {
  const actual = { ...jest.requireActual('../../components/journal/deleteEntryCopy') };
  return Object.defineProperty(actual, 'DELETE_ENTRY_COPY_REVIEWED', { get: () => mockDeleteCopyReviewed });
});
jest.mock('expo-network', () => {
  if (mockNetworkMissing) throw new Error('native module missing');
  return {
    getNetworkStateAsync: (...a: unknown[]) => mockNetwork(...a),
    ...(mockNetworkListenerMissing ? {} : { addNetworkStateListener: (...a: unknown[]) => mockListen(...a) }),
  };
});
let drain: typeof import('../transcriptionDrain');
let notifications: typeof import('../transcriptionDrain/notifications');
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
beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockNetworkMissing = false;
  mockNetworkListenerMissing = false;
  mockDeleteCopyReviewed = true;
  jest.resetModules();
  {
    runtime = require('../transcriptionQueueRuntime').queueRuntime;
    drain = require('../transcriptionDrain');
    notifications = require('../transcriptionDrain/notifications');
  }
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

it('does not register a reconnect drain when expo-network has no listener API', () => {
  mockNetworkListenerMissing = true;
  const { registerReconnectDrain } = require('../transcriptionDrain/network');

  registerReconnectDrain();

  expect(mockListen).not.toHaveBeenCalled();
  expect(runtime.reconnectSub).toBeNull();
});

it('releases the lock when no transcriber is configured', async () => {
  queue();
  await expect(drain.drainTranscriptions()).rejects.toThrow('resolver not configured');
  expect(runtime.transcribeInFlight).toBe(false);
});
it('defers unauthenticated work and parks another account’s take', async () => {
  queue(); uid = null;
  await run();
  expect(runtime.queueState.queue).toHaveLength(1);
  uid = 'u2'; await run();
  expect(runtime.queueState.queue).toHaveLength(0);
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(engine.prepare).not.toHaveBeenCalled();
});
it('contains active-session callback failures and never notifies a missing or different session', async () => {
  callbacks.onPending.mockImplementation(() => { throw new Error('pending'); });
  callbacks.onFailed.mockImplementation(() => { throw new Error('failed'); });
  callbacks.onOffline.mockImplementation(() => { throw new Error('offline'); });
  callbacks.onAlreadySubmitted.mockRejectedValue(new Error('already submitted'));
  const job = { jobId: '1', durationSec: 10, promptId: null, createdAt: 100, uid: 'u1' };
  drain.notifyPending(job);
  drain.notifyFailed('1', 'failed', 'u1');
  notifications.notifyOffline('1', 'u1');
  await notifications.notifyAlreadySubmitted('1', 'u1');
  expect(mockCapture).toHaveBeenCalledTimes(4);
  uid = 'u2';
  drain.notifyPending(job); drain.notifyFailed('1', 'failed', 'u1'); notifications.notifyOffline('1', 'u1');
  await notifications.notifyAlreadySubmitted('1', 'u1');
  runtime.transcriptionCallbacks = null;
  drain.notifyPending(job); drain.notifyFailed('1', 'failed', 'u1'); notifications.notifyOffline('1', 'u1');
  await notifications.notifyAlreadySubmitted('1', 'u1');
  expect(callbacks.onPending).toHaveBeenCalledTimes(1);
  expect(callbacks.onFailed).toHaveBeenCalledTimes(1);
  expect(callbacks.onOffline).toHaveBeenCalledTimes(1);
  expect(callbacks.onAlreadySubmitted).toHaveBeenCalledTimes(1);
});
// GOO-910: the pending card carries the subject the take is about, from the job.
it('hands the pending card the job\'s subject, and null for a take about nothing', () => {
  drain.notifyPending({ jobId: '1', durationSec: 10, promptId: null, createdAt: 100, uid: 'u1', subject: { kind: 'part', id: 'p1' } });
  expect(callbacks.onPending).toHaveBeenLastCalledWith('1', 10, null, 100, 'transcribing', { kind: 'part', id: 'p1' });
  drain.notifyPending({ jobId: '2', durationSec: 10, promptId: 's1', createdAt: 100, uid: 'u1' }, 'consent');
  expect(callbacks.onPending).toHaveBeenLastCalledWith('2', 10, 's1', 100, 'consent', null);
});
it('shows stranded takes without exposing their metadata and captures callback failures', () => {
  drain.notifyStranded('foreign', 123);
  expect(callbacks.onPending).toHaveBeenCalledWith('foreign', 0, null, 123, 'stranded');

  callbacks.onPending.mockImplementation(() => { throw new Error('pending'); });
  drain.notifyStranded('foreign', 123);
  expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'onStranded' } });
});
it('does not show stranded cards without an active account or wired callbacks', () => {
  uid = null;
  drain.notifyStranded('foreign', 123);
  expect(callbacks.onPending).not.toHaveBeenCalled();

  runtime.transcriptionCallbacks = null;
  drain.notifyStranded('foreign', 123);
  expect(callbacks.onPending).not.toHaveBeenCalled();
});
it.each([false, true])('cleans already-submitted work without submitting twice, callback throws=%s', async throws => {
  queue({ submittedEntryId: 'entry' });
  if (throws) callbacks.onAlreadySubmitted.mockRejectedValue(new Error('reload'));
  await run();
  expect(callbacks.onAlreadySubmitted).toHaveBeenCalledWith('1');
  expect(runtime.persistedJobs).toEqual([]);
  expect(engine.transcribe).not.toHaveBeenCalled();
  expect(mockDeleteWav).toHaveBeenCalled();
});
it.each([
  ['an already-submitted job', { submittedEntryId: 'entry' }],
  ['a local transcript', {}],
  ['an uploaded audio take', { durationSec: 200 }],
])('removes the durable job and WAV after %s is accepted', async (_path, patch) => {
  queue(patch);

  await run();

  expect(runtime.persistedJobs).toEqual([]);
  expect(mockDeleteWav).toHaveBeenCalledWith('take.wav', { idempotent: true });
});
it.each(['missing', 'empty', 'http-low', 'http-high'])('retains failed uploads: %s', async failure => {
  queue({ durationSec: 200, networkAttempts: 3 });
  if (failure === 'missing') mockInfo.mockResolvedValue({ exists: false });
  if (failure === 'empty') mockInfo.mockResolvedValue({ exists: true, size: 0 });
  if (failure.startsWith('http')) mockUpload.mockResolvedValue({ status: failure === 'http-low' ? 199 : 500 });
  await run();
  expect(callbacks.onAudioUploaded).not.toHaveBeenCalled();
  expect(callbacks.onFailed).toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(mockDeleteWav).not.toHaveBeenCalled();
});
it.each(['ok', 'throws', 'hangs', 'raw'])('cleans provably unadmitted cloud audio best-effort: %s', async cleanup => {
  queue({ durationSec: 200 });
  callbacks.onAudioUploaded.mockRejectedValue({ message: 'trial_exhausted' });
  if (cleanup === 'throws') mockDeleteAudio.mockRejectedValue(new Error('cleanup'));
  if (cleanup === 'raw') mockDeleteAudio.mockRejectedValue(null);
  if (cleanup === 'hangs') mockDeleteAudio.mockImplementation(() => new Promise(() => {}));
  const running = run();
  await jest.runAllTimersAsync(); await running;
  expect(mockDeleteAudio).toHaveBeenCalledWith('u1/take.wav');
  // The suite runs as iOS, whose card names GoodParts Pro (goodparts-7sf).
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', expect.stringContaining('GoodParts Pro'));
  expect(runtime.persistedJobs).toHaveLength(1);
});
it('preserves ambiguous cloud admits for safe retry', async () => {
  queue({ durationSec: 200, networkAttempts: 3 });
  callbacks.onAudioUploaded.mockRejectedValue(new Error('Network request failed'));
  await run();
  expect(mockDeleteAudio).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});
it.each(['no-speech', 'prepare-failed', 'raw-error', 'session-mismatch'])('handles terminal outcomes: %s', async outcome => {
  queue(); engine.id = 'whisperOnDevice';
  if (outcome === 'no-speech') engine.transcribe.mockResolvedValue('');
  if (outcome === 'prepare-failed') engine.prepare.mockRejectedValue(new Error('model'));
  if (outcome === 'raw-error') engine.transcribe.mockRejectedValue(null);
  if (outcome === 'session-mismatch') engine.transcribe.mockRejectedValue({ message: 'session_mismatch' });
  await run();
  expect(callbacks.onFailed).toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(outcome === 'no-speech' ? 0 : 1);
});
it('rechecks a changed engine before it sends audio', async () => {
  queue();
  drain.setActiveTranscriberResolver(jest.fn().mockReturnValueOnce({ ...engine, id: 'whisperOnDevice' }).mockReturnValue(engine));
  await drain.drainTranscriptions();
  // The collection gate asks for every engine (GOO-918), so the first pass under the stale
  // on-device engine asks too, and the re-run under cloud asks again before anything is sent.
  expect(mockConsent).toHaveBeenCalledTimes(2);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
});
it.each(['before-upload', 'after-upload', 'after-transcribe'])('defers when a session disappears %s', async phase => {
  queue({ durationSec: phase === 'after-transcribe' ? 10 : 200 });
  if (phase === 'before-upload') engine.prepare.mockImplementation(async () => { uid = null; });
  if (phase === 'after-upload') mockUpload.mockImplementation(async () => { uid = null; return { status: 200 }; });
  if (phase === 'after-transcribe') engine.transcribe.mockImplementation(async () => { uid = null; return 'I feel sad today, again'; });
  await run();
  expect(callbacks.onTranscribed).not.toHaveBeenCalled();
  expect(callbacks.onAudioUploaded).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1);
});
it('keeps offline work queued and tolerates an offline callback failure', async () => {
  queue(); mockNetwork.mockResolvedValue({ isConnected: false });
  callbacks.onOffline.mockImplementation(() => { throw new Error('UI'); });
  await run(); await run();
  expect(mockListen).toHaveBeenCalledTimes(1);
  expect(runtime.queueState.queue).toHaveLength(1);
  expect(mockCapture).toHaveBeenCalled();
});
it('assumes online when the native connectivity probe fails', async () => {
  queue(); mockNetwork.mockRejectedValue(new Error('probe'));
  await run();
  expect(callbacks.onTranscribed).toHaveBeenCalled();
});

it('degrades to an online attempt when expo-network cannot load, including retry registration', async () => {
  mockNetworkMissing = true;
  queue(); engine.transcribe.mockRejectedValueOnce(new Error('Network request failed'));
  await run();
  expect(mockListen).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1);
  await jest.runAllTimersAsync();
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
});

it('replaces an existing retry timer and ignores duplicate/offline reconnect events', async () => {
  queue(); mockNetwork.mockResolvedValue({ isConnected: false });
  await run();
  const listener = mockListen.mock.calls[0][0];
  listener({ isConnected: false });
  expect(mockNetwork).toHaveBeenCalledTimes(1);
  runtime.retryTimer = setTimeout(() => { throw new Error('stale retry'); }, 1000);
  mockNetwork.mockResolvedValue({ isConnected: true });
  engine.transcribe.mockRejectedValueOnce(new Error('Network request failed'));
  listener({ isConnected: true });
  // Let the reconnect drain reach its retry timer without advancing that timer.
  for (let i = 0; i < 50; i++) await Promise.resolve();
  expect(runtime.retryTimer).not.toBeNull();
  runtime.reconnectSub = null;
  listener({ isConnected: true });
  for (let i = 0; i < 50; i++) await Promise.resolve();
  await jest.runAllTimersAsync();
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
});

it.each([null, 'u2'])('skips stale offline notifications after the connectivity await: %s', async nextUid => {
  queue();
  mockNetwork.mockImplementation(async () => { uid = nextUid; if (nextUid === null) runtime.transcriptionCallbacks = null; return { isConnected: false }; });
  await run();
  expect(callbacks.onOffline).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

it.each([null, 'u2'])('rechecks submitted-job ownership: %s', async nextUid => {
  queue({ submittedEntryId: 'entry' });
  callbacks.currentUid.mockReturnValueOnce('u1').mockReturnValue(nextUid);
  await run();
  expect(callbacks.onAlreadySubmitted).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('does not write an already-submitted card into a newly active session', async () => {
  queue({ submittedEntryId: 'entry' });
  callbacks.currentUid.mockReturnValueOnce('u1').mockReturnValueOnce('u1').mockReturnValue('u2');
  await run();
  expect(callbacks.onAlreadySubmitted).not.toHaveBeenCalled();
});

it.each([new Error('session read'), 'session read', null])('retains a submitted job if cleanup cannot check its session: %s', async error => {
  queue({ submittedEntryId: 'entry' });
  const dev = __DEV__;
  Object.defineProperty(global, '__DEV__', { value: error !== null, configurable: true });
  callbacks.currentUid.mockReturnValueOnce('u1').mockReturnValueOnce('u1').mockImplementationOnce(() => { throw error; }).mockReturnValue('u1');
  await run();
  Object.defineProperty(global, '__DEV__', { value: dev, configurable: true });
  expect(mockCapture).toHaveBeenCalledWith(error, { tags: { flow: 'completeSubmittedJob' } });
  expect(runtime.persistedJobs).toHaveLength(1);
});

it.each(['before-upload', 'after-upload'])('parks a long take when the active owner changes %s', async phase => {
  queue({ durationSec: 200 });
  if (phase === 'before-upload') engine.prepare.mockImplementation(async () => { uid = 'u2'; });
  else mockUpload.mockImplementation(async () => { uid = 'u2'; return { status: 200 }; });
  await run();
  expect(callbacks.onAudioUploaded).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toEqual([]);
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('defers if consent resolution loses the active session', async () => {
  queue(); mockConsent.mockImplementation(async () => { uid = null; return true; });
  await run();
  expect(engine.transcribe).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1);
});

// A take refused because the WITHDRAWAL AUTHORITY could not be read is retryable; one refused
// for want of consent is not. Parking the first out of queueState made the armed reconnect
// listener useless — its drainTranscriptions() -> startNext() found nothing to re-check, so the
// take stayed stuck after the listener had fired its single time.
it('keeps a take the withdrawal authority could not answer re-checkable on reconnect', async () => {
  queue();
  mockConsent.mockImplementationOnce(async (_take: unknown, onAuthorityFailure: () => void) => {
    onAuthorityFailure();
    return false;
  });

  await run();

  expect(engine.transcribe).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1); // deferred, not parked
  expect(runtime.queueState.activeId).toBeNull();
  expect(runtime.consentWaiting.has('1')).toBe(false); // no consent write unblocks this
  expect(callbacks.onOffline).toHaveBeenCalledWith('1');
  expect(mockListen).toHaveBeenCalledTimes(1);

  mockListen.mock.calls[0][0]({ isConnected: true });
  for (let i = 0; i < 50; i++) await Promise.resolve();
  await jest.runAllTimersAsync();

  expect(mockConsent).toHaveBeenCalledTimes(2);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
});

it('still parks a take that simply has no consent, and arms no reconnect listener for it', async () => {
  queue();
  mockConsent.mockResolvedValue(false);

  await run();

  expect(runtime.queueState.queue).toHaveLength(0);
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(callbacks.onPending).toHaveBeenCalledWith('1', 10, null, 100, 'consent', null);
  expect(mockListen).not.toHaveBeenCalled();
});

it('never sends a take discarded while preparation was pending', async () => {
  queue();
  engine.prepare.mockImplementation(async () => { runtime.discardsInFlight.set('1', Promise.resolve('discarded')); });
  await run();
  expect(engine.transcribe).not.toHaveBeenCalled();
  expect(mockUpload).not.toHaveBeenCalled();
});

it('defers a cloud ownership refusal when the session is unresolved', async () => {
  const { TranscribeOwnershipMismatchError } = require('../transcription/cloudAssemblyAI');
  queue(); engine.transcribe.mockImplementation(async () => { uid = null; throw new TranscribeOwnershipMismatchError(); });
  await run();
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toHaveLength(1);
});

it('retains terminal failures in production without relying on diagnostic logging', async () => {
  queue({ durationSec: 200 }); callbacks.onAudioUploaded.mockRejectedValue({ message: 'trial_exhausted' });
  mockDeleteAudio.mockRejectedValue(new Error('cleanup'));
  const dev = __DEV__;
  Object.defineProperty(global, '__DEV__', { value: false, configurable: true });
  await run();
  Object.defineProperty(global, '__DEV__', { value: dev, configurable: true });
  expect(callbacks.onFailed).toHaveBeenCalled();
  expect(mockCapture).toHaveBeenCalled();
});

it.each([false, true])('retains audio if the callback unregisters during the final identity read, long=%s', async long => {
  queue({ durationSec: long ? 200 : 10 });
  // Callback providers may tear down their registration while resolving a lost session.
  // Return the last known identity, but do not let the worker interpret no handler as a save.
  const unregister = () => callbacks.currentUid.mockImplementationOnce(() => {
    runtime.transcriptionCallbacks = null;
    return 'u1';
  });
  if (long) mockUpload.mockImplementation(async () => { unregister(); return { status: 200 }; });
  else engine.transcribe.mockImplementation(async () => { unregister(); return 'I feel sad today, again'; });
  await run();
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(mockDeleteWav).not.toHaveBeenCalled();
  expect(callbacks.onTranscribed).not.toHaveBeenCalled();
  expect(callbacks.onAudioUploaded).not.toHaveBeenCalled();
});

it.each(['', 'I feel sad.', 'one two three four'])('purges an inadmissible transcript without submitting: %j', async text => {
  queue();
  engine.transcribe.mockResolvedValue(text);
  await run();
  expect(callbacks.onTranscribed).not.toHaveBeenCalled();
  expect(callbacks.onAudioUploaded).not.toHaveBeenCalled();
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', expect.stringContaining('Nothing was saved.'));
  expect(runtime.persistedJobs).toEqual([]);
  expect(mockDeleteWav).toHaveBeenCalledWith('take.wav', { idempotent: true });
});

it.each([null, 'u2'])('parks a thin take instead of purging it when the account switched: %s', async nextUid => {
  // notifyFailed is suppressed for a non-active owner while the purge is not, so without an
  // ownership recheck a switch mid-transcription destroys the previous owner's take in silence.
  queue();
  engine.transcribe.mockResolvedValue('too short');
  // Two 'u1' reads first so the switch lands AFTER transcribe(), on the new recheck, rather
  // than on the gate that already runs before it.
  callbacks.currentUid.mockReturnValueOnce('u1').mockReturnValueOnce('u1').mockReturnValue(nextUid);
  await run();
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(mockDeleteWav).not.toHaveBeenCalled();
  expect(callbacks.onFailed).not.toHaveBeenCalled();
});

it('keeps the take retryable when the thin-take purge cannot delete the audio', async () => {
  // deleteWav reports failure by returning false. Claiming "Nothing was saved" here would be
  // false, and would strip the take of its retry/discard controls.
  queue();
  engine.transcribe.mockResolvedValue('too short');
  mockDeleteWav.mockRejectedValueOnce(new Error('disk'));
  await run();
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', expect.stringContaining('may appear again'));
  expect(callbacks.onFailed).not.toHaveBeenCalledWith('1', expect.stringContaining('Nothing was saved.'));
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('offers no retry when the thin take audio went but its record did not', async () => {
  // Reported by Seer: with the WAV gone there is nothing left to re-transcribe, so Retry could
  // only fail. The record survived, so this is not the clean-purge message either.
  queue();
  engine.transcribe.mockResolvedValue('too short');
  const storage = jest.requireMock('@react-native-async-storage/async-storage') as { setItem: jest.Mock };
  storage.setItem.mockRejectedValueOnce(new Error('disk full'));
  await run();
  expect(mockDeleteWav).toHaveBeenCalled();
  expect(callbacks.onFailed).toHaveBeenCalledWith(
    '1',
    expect.stringContaining('clearing its record from this device did not finish'),
  );
});

it.each([
  ['part', 10, 'subject_not_owned_no_entry'],
  ['mention', 1000, 'subject_not_owned'],
] as const)('makes a merged %s reflection recoverable at %s seconds', async (kind, durationSec, message) => {
  queue({ mergedFrom: 'anon', subject: { kind, id: 'folded' }, durationSec });
  const submit = durationSec === 10 ? callbacks.onTranscribed : callbacks.onAudioUploaded;
  submit.mockRejectedValueOnce(fromPostgrestError({ message, code: '42501', details: '', hint: '' }));
  await run();
  expect(runtime.persistedJobs[0]).toMatchObject({ uid: 'u1', mergedFrom: 'anon', subject: null });
  expect(mockDeleteWav).not.toHaveBeenCalled();
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', expect.stringContaining('Retry without that link to finish saving it'));
  // A relaunch/Retry reads the patched durable record and keeps the same idempotency identity.
  runtime.queueState = { activeId: null, queue: [...runtime.persistedJobs] };
  await run();
  const subjectIndex = durationSec === 10 ? 5 : 4;
  expect(submit.mock.calls[0][subjectIndex]).toEqual({ kind, id: 'folded' });
  expect(submit.mock.calls[1][subjectIndex]).toBeNull();
  expect(submit.mock.calls[0][3]).toBe(submit.mock.calls[1][3]);
  expect(runtime.persistedJobs).toEqual([]);
});

it('retains the link and recording if persisting recovery fails', async () => {
  queue({ mergedFrom: 'anon', subject: { kind: 'part', id: 'folded' } });
  callbacks.onTranscribed.mockRejectedValue(new Error('subject_not_owned_no_entry'));
  require('@react-native-async-storage/async-storage').setItem.mockRejectedValueOnce(new Error('disk'));
  await run();
  expect(runtime.persistedJobs[0].subject).toEqual({ kind: 'part', id: 'folded' });
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', expect.stringContaining('could not prepare it for retry'));
  expect(mockDeleteWav).not.toHaveBeenCalled();
});
it.each([null, 'other'])('does not change a reflection after the active account becomes %s', async nextUid => {
  queue({ mergedFrom: 'anon', subject: { kind: 'part', id: 'folded' } });
  callbacks.onTranscribed.mockImplementationOnce(async () => { uid = nextUid; throw new Error('subject_not_owned'); });
  await run();
  expect(runtime.persistedJobs[0].subject).toEqual({ kind: 'part', id: 'folded' });
  expect(callbacks.onFailed).not.toHaveBeenCalled();
});
it('does not restore a failed card if discard happens during the recovery write', async () => {
  queue({ mergedFrom: 'anon', subject: { kind: 'part', id: 'folded' } });
  callbacks.onTranscribed.mockRejectedValue(new Error('subject_not_owned'));
  require('@react-native-async-storage/async-storage').setItem.mockImplementationOnce(async () => {
    runtime.discardsInFlight.set('1', Promise.resolve('discarded'));
    runtime.queueState = { activeId: null, queue: [] };
  });
  await run();
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toEqual([]);
});
it('does not remove a valid merged subject preemptively', async () => {
  queue({ mergedFrom: 'anon', subject: { kind: 'mention', id: 'survivor' } });
  await run();
  expect(callbacks.onTranscribed.mock.calls[0][5]).toEqual({ kind: 'mention', id: 'survivor' });
});
it('keeps an unmerged subject on the same server rejection', async () => {
  queue({ subject: { kind: 'part', id: 'unowned' } });
  callbacks.onTranscribed.mockRejectedValue(new Error('subject_not_owned_no_entry'));
  await run();
  expect(runtime.persistedJobs[0].subject).toEqual({ kind: 'part', id: 'unowned' });
  expect(callbacks.onFailed.mock.calls[0][1]).not.toContain('regular entry');
  expect(mockDeleteWav).not.toHaveBeenCalled();
});

// GOO-764. The daily cap refuses a subscriber as readily as a free user, so its card cannot say
// "out of free entries". Each gate gets its own copy, on both admit paths, as the paths throw it.
it.each([
  ['trial_exhausted', 10, STORE_TRIAL_SAVE_GATE_MESSAGE],
  ['trial_exhausted', 200, STORE_TRIAL_SAVE_GATE_MESSAGE],
  ['daily_quota_exceeded', 10, DAILY_LIMIT_MESSAGE],
  ['daily_quota_exceeded', 200, DAILY_LIMIT_MESSAGE],
])('fails a take refused with %s (%ss) with that gate\'s copy, unreported, the recording kept', async (code, durationSec, copy) => {
  queue({ durationSec });
  const refusal = fromPostgrestError({ message: code, code: 'P0001' });
  callbacks.onTranscribed.mockRejectedValue(refusal);
  callbacks.onAudioUploaded.mockRejectedValue(refusal);
  const running = run();
  await jest.runAllTimersAsync(); await running;
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', copy);
  expect(mockCapture).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(mockDeleteWav).not.toHaveBeenCalled();
});

// GOO-786: a letter take hands its addressee to the save, and a refused addressee is dropped so the
// take saves as a plain one, on both admit paths, without deleting the uploaded audio.
const LETTER_PART = '5b1c0f7e-3c1a-4c7e-9a52-0e3f4c2b8d11';
it.each([10, 1000])('hands a letter take its addressee at %s seconds, and a plain take null', async (durationSec) => {
  const submit = durationSec === 10 ? callbacks.onTranscribed : callbacks.onAudioUploaded;
  const addresseeIndex = durationSec === 10 ? 7 : 6;
  queue({ durationSec, addressee: { kind: 'to_part', partId: LETTER_PART } });
  await run();
  expect(submit.mock.calls[0][addresseeIndex]).toEqual({ kind: 'to_part', partId: LETTER_PART });
  queue({ durationSec });
  await run();
  expect(submit.mock.calls[1][addresseeIndex]).toBeNull();
});
it('submits a stored addressee that no longer validates as a plain take', async () => {
  queue({ addressee: { kind: 'to_part', pendingPartName: 'Self' } });
  await run();
  expect(callbacks.onTranscribed.mock.calls[0][7]).toBeNull();
});
// GOO-787 review: a refused addressee never turns a letter into a plain take behind the user's back.
// The take waits on its card with a line that says so; Retry (or the next launch's requeue) saves it plain.
it.each([
  [10, 'letter_part_not_owned', '42501'],
  [1000, 'letter_self_is_not_a_part', '22023'],
] as const)('holds a refused letter for the user at %s seconds (%s), and Retry saves it plain', async (durationSec, message, code) => {
  queue({ durationSec, addressee: { kind: 'to_part', partId: LETTER_PART } });
  const submit = durationSec === 10 ? callbacks.onTranscribed : callbacks.onAudioUploaded;
  const addresseeIndex = durationSec === 10 ? 7 : 6;
  submit.mockRejectedValueOnce(fromPostgrestError({ message, code, details: '', hint: '' }));
  await run();
  expect(submit).toHaveBeenCalledTimes(1);
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', LETTER_COPY.failedRecordingAddressee);
  expect(runtime.queueState.queue).toEqual([]);
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(runtime.persistedJobs[0].addressee).toBeNull();
  expect(mockDeleteAudio).not.toHaveBeenCalled();
  expect(mockDeleteWav).not.toHaveBeenCalled();
  // Retry reads the patched durable record: the same take, now without the addressee.
  runtime.queueState = { activeId: null, queue: [...runtime.persistedJobs] };
  await run();
  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit.mock.calls[0][addresseeIndex]).toEqual({ kind: 'to_part', partId: LETTER_PART });
  expect(submit.mock.calls[1][addresseeIndex]).toBeNull();
  expect(submit.mock.calls[0][3]).toBe(submit.mock.calls[1][3]);
  expect(runtime.persistedJobs).toEqual([]);
});
it('keeps the addressee and fails the card for Retry when the drop cannot be persisted', async () => {
  queue({ addressee: { kind: 'to_person', personName: 'Sam' } });
  callbacks.onTranscribed.mockRejectedValue(new Error('letter_addressee_invalid'));
  require('@react-native-async-storage/async-storage').setItem.mockRejectedValueOnce(new Error('disk'));
  await run();
  expect(runtime.persistedJobs[0].addressee).toEqual({ kind: 'to_person', personName: 'Sam' });
  expect(callbacks.onFailed).toHaveBeenCalledWith('1', expect.stringContaining('could not prepare it for retry'));
  expect(mockDeleteWav).not.toHaveBeenCalled();
});
it('does not fail a letter take discarded while its addressee drop was written', async () => {
  queue({ addressee: { kind: 'to_person', personName: 'Sam' } });
  callbacks.onTranscribed.mockRejectedValue(new Error('letter_person_not_owned'));
  require('@react-native-async-storage/async-storage').setItem.mockImplementationOnce(async () => {
    runtime.discardsInFlight.set('1', Promise.resolve('discarded'));
    runtime.queueState = { activeId: null, queue: [] };
  });
  await run();
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toEqual([]);
});
it.each([null, 'other'])('leaves a letter take alone after the active account becomes %s', async (nextUid) => {
  queue({ addressee: { kind: 'to_person', personName: 'Sam' } });
  callbacks.onTranscribed.mockImplementationOnce(async () => { uid = nextUid; throw new Error('letter_person_not_owned'); });
  await run();
  expect(runtime.persistedJobs[0].addressee).toEqual({ kind: 'to_person', personName: 'Sam' });
  expect(callbacks.onFailed).not.toHaveBeenCalled();
});
it('treats a letter rejection on a take with no addressee as an ordinary failure', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValue(new Error('letter_part_not_owned'));
  await run();
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  expect(callbacks.onFailed).toHaveBeenCalledTimes(1);
});

// GOO-1040 review: a take whose entry exists but carries a delete stamp (another device's delete
// answered 'kept', or its cancel is still owed). The row references the upload, so the audio and
// the WAV stay; the server refusing on purpose is not a fault, so nothing reaches Sentry. The card
// keeps its existing line until reviewed copy for it exists.
describe('a take whose entry is being deleted (GOO-1040)', () => {
  const refusal = () => fromPostgrestError({ message: 'entry_deleting', code: 'P0001', details: '', hint: '' });

  it.each([
    ['a long take', 200],
    ['a short take', 10],
  ])('keeps %s and its recording, fails its card, and reports nothing', async (_label, durationSec) => {
    queue({ durationSec });
    const submit = durationSec === 10 ? callbacks.onTranscribed : callbacks.onAudioUploaded;
    submit.mockRejectedValueOnce(refusal());
    await run();
    expect(mockDeleteAudio).not.toHaveBeenCalled();
    expect(mockDeleteWav).not.toHaveBeenCalled();
    expect(runtime.persistedJobs).toHaveLength(1);
    expect(callbacks.onFailed).toHaveBeenCalledWith('1', 'entry_deleting [code=P0001]');
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('shows nothing for a take discarded meanwhile', async () => {
    queue({ durationSec: 200 });
    callbacks.onAudioUploaded.mockImplementationOnce(async () => {
      runtime.discardsInFlight = new Map([...runtime.discardsInFlight, ['1', Promise.resolve('discarded' as const)]]);
      throw refusal();
    });
    await run();
    expect(callbacks.onFailed).not.toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('leaves the take alone after the account changed', async () => {
    queue({ durationSec: 200 });
    callbacks.onAudioUploaded.mockImplementationOnce(async () => {
      uid = 'u2';
      throw refusal();
    });
    await run();
    expect(callbacks.onFailed).not.toHaveBeenCalled();
    expect(runtime.persistedJobs).toHaveLength(1);
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

describe('a take whose entry was deleted (GOO-1040)', () => {
  const { DELETE_ENTRY_COPY } = jest.requireActual('../../components/journal/deleteEntryCopy');
  const refusal = () => fromPostgrestError({ message: 'entry_deleted', code: 'P0001', details: '', hint: '' });

  it.each([
    ['a long take, whose upload it also removes', 200],
    ['a short take', 10],
  ])('removes %s from this phone, so Retry can never send the deleted recording again', async (_label, durationSec) => {
    queue({ durationSec });
    const submit = durationSec === 10 ? callbacks.onTranscribed : callbacks.onAudioUploaded;
    submit.mockRejectedValueOnce(refusal());
    await run();
    if (durationSec === 200) expect(mockDeleteAudio).toHaveBeenCalledWith('u1/take.wav');
    expect(mockDeleteWav).toHaveBeenCalledWith('take.wav', { idempotent: true });
    expect(runtime.persistedJobs).toEqual([]);
    expect(runtime.queueState.queue).toEqual([]);
    expect(callbacks.onFailed).toHaveBeenCalledWith('1', DELETE_ENTRY_COPY.takeEntryDeleted);
    // The server refusing on purpose is not a fault.
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('says the removal did not finish when the recording stayed', async () => {
    queue({ durationSec: 200 });
    callbacks.onAudioUploaded.mockRejectedValueOnce(refusal());
    mockDeleteWav.mockRejectedValueOnce(new Error('disk'));
    await run();
    expect(runtime.persistedJobs).toHaveLength(1);
    expect(callbacks.onFailed).toHaveBeenCalledWith('1', DELETE_ENTRY_COPY.takeEntryDeletedKept);
  });

  it('keeps the line it showed before while the copy is unreviewed, and still removes the take', async () => {
    mockDeleteCopyReviewed = false;
    queue({ durationSec: 200 });
    callbacks.onAudioUploaded.mockRejectedValueOnce(new Error('entry_deleted'));
    await run();
    expect(runtime.persistedJobs).toEqual([]);
    expect(callbacks.onFailed).toHaveBeenCalledWith('1', 'entry_deleted');
  });

  it('removes nothing when the account changed before it could', async () => {
    queue({ durationSec: 200 });
    callbacks.onAudioUploaded.mockImplementationOnce(async () => {
      uid = 'u2';
      throw new Error('entry_deleted');
    });
    await run();
    expect(mockDeleteWav).not.toHaveBeenCalled();
    expect(runtime.persistedJobs).toHaveLength(1);
    expect(callbacks.onFailed).not.toHaveBeenCalled();
  });

  // GOO-1040: a take held as entry_deleting whose entry this phone just confirmed deleted gets what
  // Retry would give it, without a round trip: its WAV and record go, and the entry-deleted card.
  describe('settling a held take after its entry’s delete is confirmed', () => {
    const settle = (jobId: string) =>
      (require('../transcriptionDrain/entryDeletedTake') as typeof import('../transcriptionDrain/entryDeletedTake'))
        .settleTakeOfDeletedEntry(jobId);
    function hold(patch: Partial<TranscriptionJob> = {}) {
      const j = { ...job, ...patch };
      runtime.queueState = { activeId: null, queue: [] };
      runtime.persistedJobs = [j];
    }

    it('removes the WAV and the record, and shows the entry-deleted line', async () => {
      hold();
      await expect(settle('1')).resolves.toBe(true);
      expect(mockDeleteWav).toHaveBeenCalledWith('take.wav', { idempotent: true });
      expect(runtime.persistedJobs).toEqual([]);
      expect(callbacks.onFailed).toHaveBeenCalledWith('1', DELETE_ENTRY_COPY.takeEntryDeleted);
      expect(mockDeleteAudio).not.toHaveBeenCalled();
    });

    it('says the removal did not finish when the recording stayed', async () => {
      hold();
      mockDeleteWav.mockRejectedValueOnce(new Error('disk'));
      await expect(settle('1')).resolves.toBe(false);
      expect(runtime.persistedJobs).toHaveLength(1);
      expect(callbacks.onFailed).toHaveBeenCalledWith('1', DELETE_ENTRY_COPY.takeEntryDeletedKept);
    });

    it('keeps the old line while the copy is unreviewed, and still removes the take', async () => {
      mockDeleteCopyReviewed = false;
      hold();
      await expect(settle('1')).resolves.toBe(true);
      expect(callbacks.onFailed).toHaveBeenCalledWith('1', 'entry_deleted');
    });

    it('reads a take already gone as settled, touching nothing', async () => {
      runtime.persistedJobs = [];
      await expect(settle('1')).resolves.toBe(true);
      expect(mockDeleteWav).not.toHaveBeenCalled();
      expect(callbacks.onFailed).not.toHaveBeenCalled();
    });

    it('leaves a take a Retry queued, or a discard is removing, to that path', async () => {
      queue();
      await expect(settle('1')).resolves.toBe(false);
      hold();
      runtime.discardsInFlight = new Map([['1', Promise.resolve('discarded' as const)]]);
      await expect(settle('1')).resolves.toBe(false);
      expect(mockDeleteWav).not.toHaveBeenCalled();
      expect(callbacks.onFailed).not.toHaveBeenCalled();
    });

    it('shows nothing for a take discarded while it was being removed', async () => {
      hold();
      mockDeleteWav.mockImplementationOnce(async () => {
        runtime.discardsInFlight = new Map([['1', Promise.resolve('discarded' as const)]]);
      });
      await settle('1');
      expect(callbacks.onFailed).not.toHaveBeenCalled();
    });
  });

  it('shows nothing for a take discarded while it was being removed', async () => {
    queue({ durationSec: 200 });
    callbacks.onAudioUploaded.mockRejectedValueOnce(new Error('entry_deleted'));
    mockDeleteWav.mockImplementationOnce(async () => {
      runtime.discardsInFlight = new Map([...runtime.discardsInFlight, ['1', Promise.resolve('discarded' as const)]]);
    });
    await run();
    expect(callbacks.onFailed).not.toHaveBeenCalled();
  });
});
