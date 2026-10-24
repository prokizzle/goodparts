/**
 * `consentWaitingTakeCount()` counts only consent-waiting takes that are still real: present in
 * the durable set and owned by the account live right now (GOO-676 Copilot review on #457).
 *
 * The bug this guards: `consentWaiting` is an in-memory set the drain only ever adds jobIds to.
 * Its raw size counted a discarded waiting take forever, and after a switch from account A to B
 * it kept counting A's waiting take for B — whose sign-in warning would then point at a consent
 * card that was deleted, or that belongs to an account B never sees. Driven through recording.ts
 * for real, as in recordingConsentWait.test.ts: only the native and network edges are mocked, and
 * the queue, persistence, consent store and drain run for real.
 */
import type { TranscriptionCallbacks } from '../recording';
import { CLOUD_CONSENT_VERSION } from '../transcriptionPreferenceState';

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const PREFERENCE_KEY = 'goodparts:transcriptionPreference';
const wavFor = (jobId: string) => `file:///docs/whisper/recording-${jobId}.wav`;

/** Consent already stored, in the per-account shape, for the given uid at the current version. */
function storeConsent(uid: string): void {
  mockStore.set(
    PREFERENCE_KEY,
    JSON.stringify({ choice: null, cloudConsents: { [uid]: { at: 5, version: CLOUD_CONSENT_VERSION } } }),
  );
}

const mockStore = new Map<string, string>();
const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockDeleteAsync = jest.fn();
const mockGetInfoAsync = jest.fn();
const mockReadDirectoryAsync = jest.fn();
const mockUploadAsync = jest.fn();
const mockPrepare = jest.fn();
const mockTranscribe = jest.fn();
const mockCreateUploadUrl = jest.fn();
const mockAddNetworkStateListener = jest.fn();
const mockIsOnline = jest.fn();
const mockActiveTranscriberId = jest.fn<string, []>();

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
  uploadAsync: (...args: unknown[]) => mockUploadAsync(...args),
}));
jest.mock('expo-file-system', () => ({ File: function File() {}, FileMode: {} }));
jest.mock('expo-audio', () => ({ AudioModule: {}, setAudioModeAsync: () => Promise.resolve() }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake: () => {} }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({
    isConnected: mockIsOnline(),
    isInternetReachable: mockIsOnline(),
  }),
  addNetworkStateListener: (...args: unknown[]) => mockAddNetworkStateListener(...args),
}));
// Virtual: whisper.rn's package exports do not expose the root import recording.ts uses.
jest.mock('whisper.rn', () => ({ initWhisper: () => Promise.reject(new Error('not in tests')) }), { virtual: true });
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({}));
jest.mock('@sentry/react-native', () => ({
  captureException: () => {},
  addBreadcrumb: () => {},
}));
jest.mock('../sentry', () => ({ addAppBreadcrumb: () => {} }));
jest.mock('../audioFocus', () => ({
  abandonRecordingFocus: () => {},
  requestRecordingFocus: () => {},
  subscribeAudioFocusChange: () => () => {},
}));
// The collection grant always reads the withdrawal authority now (GOO-1082). Without an answer here
// the grant reads as unknown, the drain defers on a retry timer, and that timer fires after this file
// is torn down, in whichever suite the worker runs next.
jest.mock('../../supabase/journal', () => ({
  createEntryAudioUploadUrl: (...args: unknown[]) => mockCreateUploadUrl(...args),
  deleteEntryAudio: () => Promise.resolve(),
  activeProcessingWithdrawals: () => Promise.resolve([]),
}));
// The ledger flush the gate starts is not awaited and is covered by consentLedger.test.ts.
jest.mock('../consentLedger', () => ({ flushConsentOutbox: () => Promise.resolve() }));
jest.mock('../transcription/registry', () => ({ activeTranscriberId: () => mockActiveTranscriberId() }));
jest.mock('../transcription/cloudAssemblyAI', () => {
  class TranscribeCancelledError extends Error {}
  class TranscribeOwnershipMismatchError extends Error {}
  return {
    TranscribeCancelledError,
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

async function settleAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await flush();
}

function callbacks(uid: string): jest.Mocked<TranscriptionCallbacks> & { currentUid: jest.Mock<string | null, []> } {
  return {
    onPending: jest.fn(),
    onTranscribed: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onTranscribed']>>(async () => {}),
    onFailed: jest.fn(),
    onOffline: jest.fn(), onPaused: jest.fn(),
    onAudioUploaded: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onAudioUploaded']>>(async () => {}),
    onAlreadySubmitted: jest.fn<Promise<void>, [jobId: string]>(async () => {}),
    currentUid: jest.fn<string | null, []>(() => uid),
  };
}

function take(jobId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { jobId, wavUri: wavFor(jobId), durationSec: 30, promptId: null, createdAt: 1000, uid: 'u1', ...overrides };
}

function preferenceReads(): number {
  return mockGetItem.mock.calls.filter(([key]) => key === PREFERENCE_KEY).length;
}

/**
 * A fresh recording.ts with `takes` queued, no stored cloud consent for any account (so every
 * cloud take the drain reaches parks waiting for consent), started for the live account `uid`.
 */
async function launchWaiting(
  takes: Array<Record<string, unknown>>,
  uid = 'u1',
): Promise<{ rec: Recording; cb: ReturnType<typeof callbacks> }> {
  mockStore.set(QUEUE_KEY, JSON.stringify(takes));
  mockReadDirectoryAsync.mockResolvedValue(takes.map((queued) => `recording-${String(queued.jobId)}.wav`));
  let rec!: Recording;
  jest.isolateModules(() => {
    rec = require('../recording');
  });
  const cb = callbacks(uid);
  rec.configureTranscription(cb);
  await until(() => preferenceReads() > 0);
  await settleAll();
  return { rec, cb };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockStore.clear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockGetItem.mockImplementation(async (key: string) => mockStore.get(key) ?? null);
  mockSetItem.mockImplementation(async (key: string, value: string) => {
    mockStore.set(key, value);
  });
  mockDeleteAsync.mockResolvedValue(undefined);
  mockGetInfoAsync.mockResolvedValue({ exists: true, size: 44 });
  mockPrepare.mockResolvedValue(undefined);
  mockTranscribe.mockResolvedValue('words');
  mockUploadAsync.mockResolvedValue({ status: 200 });
  mockCreateUploadUrl.mockResolvedValue({ path: 'u1/1-1000.wav', signedUrl: 'https://storage.test/upload' });
  mockAddNetworkStateListener.mockReturnValue({ remove: () => {} });
  mockActiveTranscriberId.mockReturnValue('cloudAssemblyAI');
  mockIsOnline.mockReturnValue(true);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('consentWaitingTakeCount (GOO-676)', () => {
  it('counts a live waiting take for its own account', async () => {
    const { rec, cb } = await launchWaiting([take('1')]);
    expect(cb.onPending).toHaveBeenLastCalledWith('1', 30, null, 1000, 'consent', null);
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(1);
  });

  it('counts two waiting takes for the active account', async () => {
    const { rec } = await launchWaiting([take('1'), take('2')]);
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(2);
  });

  // FAIL-BEFORE: before this fix, consentWaitingTakeCount() returned consentWaiting.size, which
  // still counted '1' after the discard removed it from persistedJobs.
  it('does not count a discarded waiting take', async () => {
    const { rec } = await launchWaiting([take('1')]);
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(1);

    await expect(rec.discardTranscription('1')).resolves.toBe('discarded');
    await settleAll();

    await expect(rec.consentWaitingTakeCount()).resolves.toBe(0);
  });

  // FAIL-BEFORE: before this fix, switching the live session from A to B left A's waiting take
  // counted for B too — the sign-in warning could point B at a card that isn't even rendered.
  it('does not count account A’s waiting take for B, and counts it again back on A', async () => {
    const { rec, cb } = await launchWaiting([take('1', { uid: 'u1' })], 'u1');
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(1);

    cb.currentUid.mockReturnValue('u2');
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(0);

    cb.currentUid.mockReturnValue('u1');
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(1);
  });

  // FAIL-BEFORE: an ordinary pending take was never actually double-counted by the old
  // implementation (it only reads `consentWaiting`), but this pins the contract that
  // pendingTakeCount and consentWaitingTakeCount diverge for a take that is merely queued —
  // it was never gated on consent, so it never entered `consentWaiting` at all.
  it('does not count an ordinary pending take that never gated on consent', async () => {
    // Consent already granted, offline instead: the take defers at the offline gate, never
    // reaching the consent gate, so it never enters `consentWaiting`.
    storeConsent('u1');
    mockIsOnline.mockReturnValue(false);
    const { rec, cb } = await launchWaiting([take('1')]);
    await settleAll();
    expect(cb.onOffline).toHaveBeenCalledWith('1');

    await expect(rec.pendingTakeCount()).resolves.toBe(1);
    await expect(rec.consentWaitingTakeCount()).resolves.toBe(0);
  });
});
