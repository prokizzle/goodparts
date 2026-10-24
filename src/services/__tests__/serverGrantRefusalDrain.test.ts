import type { TranscriptionJob } from '../transcriptionQueue';
import type { TranscriptionCallbacks } from '../recording';

// GOO-1020: the server refusing a take for want of a recorded collection grant. The admit RPCs
// raise collection_grant_missing (P0001), and the transcribe function's 403 arrives as a
// CollectionGrantRequiredError. Either way nothing was stored, so the take must wait: deferred
// with its transcript kept and woken to try again (unknown), or parked for the person (a
// withdrawal, missing). Never failed, never a Sentry event, never dropped.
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
// The stored preference, for the stale-grant drop (GOO-1020 B2): u1's own grant, marked recorded.
let mockPref: { choice: 'cloud'; cloudConsents: Record<string, { at: number; version: string; recorded?: true }>; unboundCloudConsent: null };
const mockApplyLedgerUpdate = jest.fn(async (transform: (p: typeof mockPref) => typeof mockPref) => {
  mockPref = transform(mockPref);
  return true;
});
jest.mock('../transcriptionPreference', () => ({
  hasCloudConsentForTake: (...a: unknown[]) => mockConsent(...a),
  loadTranscriptionPreference: async () => mockPref,
  applyConsentLedgerUpdate: (transform: (p: typeof mockPref) => typeof mockPref) => mockApplyLedgerUpdate(transform),
}));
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
  engine = { id: 'whisperOnDevice', prepare: jest.fn().mockResolvedValue(undefined), transcribe: jest.fn().mockResolvedValue('I feel sad today, again'), isReady: jest.fn(), release: jest.fn() };
  mockInfo.mockReset().mockResolvedValue({ exists: true, size: 100 });
  mockConsent.mockReset().mockResolvedValue(true);
  mockPref = { choice: 'cloud', cloudConsents: { u1: { at: 1, version: 'v1', recorded: true } }, unboundCloudConsent: null };
  mockNetwork.mockReset().mockResolvedValue({ isConnected: true });
  mockListen.mockReset().mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

async function run() { drain.setActiveTranscriberResolver(() => engine); await drain.drainTranscriptions(); }

it('defers a take whose save the server refused with collection_grant_missing, keeps its transcript, and saves it on the wake', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValueOnce(new Error('collection_grant_missing [code=P0001]'));

  await run();

  expect(runtime.queueState.queue).toHaveLength(1); // deferred, not failed
  expect(runtime.consentWaiting.has('1')).toBe(false); // waiting on the server, not on the person
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);

  await jest.runAllTimersAsync();

  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(2);
  expect(engine.transcribe).toHaveBeenCalledTimes(1); // the held transcript was saved, not redone
  expect(runtime.persistedJobs).toEqual([]);
});

it('parks a take the transcribe function refused because collection is withdrawn, for the person', async () => {
  queue();
  // From the registry the drain loaded (resetModules runs in beforeEach), so instanceof holds.
  const { CollectionGrantRequiredError } = require('../collectionGrant') as typeof import('../collectionGrant');
  engine.transcribe.mockRejectedValueOnce(new CollectionGrantRequiredError('missing'));

  await run();

  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('parks a take the transcribe function keeps refusing, after three tries, instead of retrying forever', async () => {
  queue();
  const { ServerGrantRefusalError } = require('../collectionGrant') as typeof import('../collectionGrant');
  engine.transcribe.mockRejectedValue(new ServerGrantRefusalError());

  await run();
  await jest.runAllTimersAsync();

  expect(engine.transcribe).toHaveBeenCalledTimes(3); // no transcript is ever held on this path
  expect(runtime.consentWaiting.has('1')).toBe(true); // parked for the person: the card asks
  expect(jest.getTimerCount()).toBe(0); // and no wake is left to try it again
  expect(runtime.serverGrantRefusals.has('1')).toBe(false);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('drops the stale recorded grant on parking, so the card offers the switch, and a fresh grant admits the take (B2)', async () => {
  queue();
  const { ServerGrantRefusalError } = require('../collectionGrant') as typeof import('../collectionGrant');
  engine.transcribe.mockRejectedValueOnce(new ServerGrantRefusalError())
    .mockRejectedValueOnce(new ServerGrantRefusalError())
    .mockRejectedValueOnce(new ServerGrantRefusalError());

  await run();
  await jest.runAllTimersAsync();

  // The device no longer holds the grant the server refused: the account reads as missing.
  expect(mockPref.cloudConsents).toEqual({});
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(callbacks.onPending.mock.lastCall?.[0]).toBe('1');
  expect(callbacks.onPending.mock.lastCall).toContain('consent'); // the pending card's collection switch

  // A fresh grant lands, and the take goes.
  mockPref = { ...mockPref, cloudConsents: { u1: { at: 2, version: 'v1', recorded: true } } };
  engine.transcribe.mockResolvedValue('I feel sad today, again');
  await drain.resumeConsentWaitingTakes();
  await jest.runAllTimersAsync();

  expect(runtime.persistedJobs).toEqual([]);
  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  expect(mockCapture).not.toHaveBeenCalled();
});

it('parks a take whose save the server keeps refusing, after three tries', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValue(new Error('collection_grant_missing [code=P0001]'));

  await run();
  await jest.runAllTimersAsync();

  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(3);
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
});

it('keeps counting through another failure in between, so a refusal that persists still parks', async () => {
  queue();
  const { ServerGrantRefusalError } = require('../collectionGrant') as typeof import('../collectionGrant');
  engine.transcribe
    .mockRejectedValueOnce(new ServerGrantRefusalError())
    .mockRejectedValueOnce(new ServerGrantRefusalError())
    .mockRejectedValueOnce(new Error('Network request failed'))
    .mockRejectedValue(new ServerGrantRefusalError());

  await run();
  await jest.runAllTimersAsync();

  // The drain's own grant check passed before every try; neither it nor the network failure
  // started the count again.
  expect(engine.transcribe).toHaveBeenCalledTimes(4);
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
});

it('clears the count once the take is saved', async () => {
  queue();
  const { ServerGrantRefusalError } = require('../collectionGrant') as typeof import('../collectionGrant');
  engine.transcribe.mockRejectedValueOnce(new ServerGrantRefusalError()).mockResolvedValue('I feel sad today, again');

  await run();
  await jest.runAllTimersAsync();

  expect(runtime.consentWaiting.has('1')).toBe(false);
  expect(runtime.serverGrantRefusals.has('1')).toBe(false);
  expect(runtime.persistedJobs).toEqual([]);
});

it('parks an audio-first take whose admit the server keeps refusing, after three tries, with its audio kept', async () => {
  engine.id = 'cloudAssemblyAI';
  queue({ durationSec: 200 });
  mockTarget.mockResolvedValue({ path: 'u1/take.wav', signedUrl: 'https://upload' });
  mockUpload.mockResolvedValue({ status: 200 });
  callbacks.onAudioUploaded.mockRejectedValue(new Error('collection_grant_missing [code=P0001]'));

  await run();
  await jest.runAllTimersAsync();

  expect(callbacks.onAudioUploaded).toHaveBeenCalledTimes(3);
  expect(engine.transcribe).not.toHaveBeenCalled();
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
  expect(runtime.persistedJobs).toHaveLength(1);
  expect(mockDeleteWav).not.toHaveBeenCalled();
});

it('reports nothing to Sentry when the real submit wrapper meets the refusal', async () => {
  queue();
  const { submitEntryWithTimeout } = require('../../store/entrySubmitFlow') as typeof import('../../store/entrySubmitFlow');
  callbacks.onTranscribed.mockImplementation(() =>
    submitEntryWithTimeout({
      submit: () => Promise.reject(new Error('collection_grant_missing [code=P0001]')),
      flowTag: 'submitEntry',
    }).then(() => undefined),
  );

  await run();
  await jest.runAllTimersAsync();

  expect(callbacks.onTranscribed).toHaveBeenCalledTimes(3);
  expect(runtime.consentWaiting.has('1')).toBe(true);
  expect(mockCapture).not.toHaveBeenCalled();
});

it('still fails any other server refusal as before', async () => {
  queue();
  callbacks.onTranscribed.mockRejectedValueOnce(new Error('not collection_grant_missing [code=P0001]'));

  await run();

  expect(callbacks.onFailed).toHaveBeenCalled();
});
