import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import type { TranscriptionCallbacks } from '../../../services/recording';
import { fromPostgrestError } from '../../../utils/errors';
import { PURCHASE_UNCONFIRMED_MESSAGE, STORE_TRIAL_SAVE_GATE_MESSAGE } from '../../../services/recordingFlowMessages';
import { PURCHASE_SYNC_RETRY_DELAYS_MS, PurchaseUnconfirmedError } from '../../../services/purchaseSyncAdmission';
import { queueRuntime } from '../../../services/transcriptionQueueRuntime';
import { initialQueueState } from '../../../services/transcriptionQueue';
import { discardTranscription, retryTranscription } from '../../../services/recording';
import { RecordingProvider, useRecording } from '../RecordingProvider';
import { LETTER_COPY } from '../../letter/letterCopy';

// GOO-764. A first purchase unlocks the app through the RevenueCat SDK at once; the server hears
// of it when the webhook reaches the worker. A take admitted in between is refused with
// trial_exhausted. Driven end to end: a queued take, the real drain in recording.ts, and this
// provider's saveEntry and submitAudioEntry, wired as useRecordingFlow wires them. Only the store,
// RevenueCat and the native and network edges are mocked.

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const WAV = 'file:///docs/whisper/recording-1.wav';
const OBJECT_PATH = 'u1/1-1000.wav';
const TRANSCRIPT = 'I felt the critic show up in the meeting today';
const TOTAL_WAIT_MS = PURCHASE_SYNC_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);

const mockStorage = new Map<string, string>();
const mockDeleteAsync = jest.fn();
const mockUploadAsync = jest.fn();
const mockTranscribe = jest.fn();
const mockDeleteEntryAudio = jest.fn();
const mockCapture = jest.fn();
let mockIsPro = true;
// What RevenueCat answers when asked afresh at a refusal. By default it agrees with the device.
const mockRefreshEntitlement = jest.fn();
const mockStore = {
  uid: 'u1',
  trialEntriesUsed: 5,
  subscriptionStatus: null,
  addEntry: jest.fn(),
  submitAudioEntry: jest.fn(),
  addPendingTranscription: jest.fn(),
  failPendingTranscription: jest.fn(),
  markOfflineTranscription: jest.fn(),
  markPausedTranscription: jest.fn(),
  resolvePendingTranscription: jest.fn(),
  loadAll: jest.fn(async () => {}),
  clearPendingTranscriptions: jest.fn(),
  retireServerPrompt: jest.fn(),
};
// The options the provider last handed the flow. The real hook reads them through a ref from
// callbacks it registers once, so the latest render's copy is the one the drain calls.
let mockFlowOptions: Record<string, (...args: never[]) => unknown> = {};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStorage.set(key, value);
    },
  },
}));
// GOO-1019: the cloud_voice kill switch holds cloud takes until the switches are read (its
// fail-safe). These takes run with every switch on, as the server seeds them.
jest.mock('../../../services/killSwitches', () => ({ ...jest.requireActual('../../../services/killSwitches'), isFeatureOn: (key: string) => key !== 'collection_grant_gate' }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  deleteAsync: (...args: unknown[]) => mockDeleteAsync(...args),
  getInfoAsync: async () => ({ exists: true, size: 44 }),
  readDirectoryAsync: async () => ['recording-1.wav'],
  uploadAsync: (...args: unknown[]) => mockUploadAsync(...args),
}));
jest.mock('expo-file-system', () => ({ File: function File() {}, FileMode: {} }));
jest.mock('expo-audio', () => ({ AudioModule: {}, setAudioModeAsync: () => Promise.resolve() }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: () => Promise.resolve(), deactivateKeepAwake: () => {} }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: () => ({ remove: () => {} }),
}));
// Virtual: whisper.rn's package exports do not expose the root import recording.ts uses.
jest.mock('whisper.rn', () => ({ initWhisper: () => Promise.reject(new Error('not in tests')) }), { virtual: true });
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({}));
jest.mock('@sentry/react-native', () => ({
  captureException: (...args: unknown[]) => mockCapture(...args),
  captureMessage: () => {},
  addBreadcrumb: () => {},
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: () => {} }));
jest.mock('../../../services/audioFocus', () => ({
  abandonRecordingFocus: () => {},
  requestRecordingFocus: () => {},
  subscribeAudioFocusChange: () => () => {},
}));
jest.mock('../../../supabase/journal', () => ({
  createEntryAudioUploadUrl: async () => ({ path: 'u1/1-1000.wav', signedUrl: 'https://storage.test/upload' }),
  deleteEntryAudio: (...args: unknown[]) => mockDeleteEntryAudio(...args),
}));
jest.mock('../../../services/transcriptionPreference', () => ({
  hasCloudConsentForTake: async () => true,
  onTranscriptionPreferenceLanded: () => () => {},
  bindUnboundCloudConsent: async () => {},
  cachedTranscriptionPreference: () => ({ choice: null, cloudConsents: {} }),
  saveCloudConsent: async () => true,
  saveTranscriptionChoice: async () => null,
}));
jest.mock('../../../services/transcription/registry', () => ({
  activeTranscriberId: () => 'cloudAssemblyAI',
  ON_DEVICE_TRANSCRIPTION_SELECTABLE: false,
}));
jest.mock('../../../services/transcription/cloudAssemblyAI', () => {
  class TranscribeOwnershipMismatchError extends Error {}
  return {
    TranscribeOwnershipMismatchError,
    cloudAssemblyAITranscriber: {
      id: 'cloudAssemblyAI',
      isReady: () => Promise.resolve(true),
      prepare: () => Promise.resolve(),
      transcribe: (...args: unknown[]) => mockTranscribe(...args),
      release: () => {},
    },
  };
});
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
jest.mock('../../../services/consentLedger', () => ({
  syncConsentLedger: jest.fn(() => Promise.resolve()),
  flushConsentOutbox: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../revenuecat/provider', () => ({
  useRevenueCat: () => ({
    isPro: mockIsPro,
    isReady: true,
    error: null,
    productsUnavailable: false,
    refreshEntitlement: mockRefreshEntitlement,
  }),
}));
// The flow's transcription wiring, as useRecordingFlow registers it: one set of callbacks, reading
// the provider's latest options, saving before resolving the card.
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: (options: Record<string, (...args: never[]) => unknown>) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    mockFlowOptions = options;
    useEffect(() => {
      const opts = () => mockFlowOptions as unknown as Record<string, (...args: unknown[]) => unknown>;
      const { configureTranscription } = require('../../../services/recording') as typeof import('../../../services/recording');
      const callbacks: TranscriptionCallbacks = {
        onPending: (jobId, durationSec, promptId, createdAt, status = 'transcribing') =>
          void opts().addPendingTranscription({ jobId, durationSec, promptId, createdAt, status }),
        onTranscribed: async (text, durationSec, promptId, jobId, clientKey, subject, ownerUid, addressee, mergedFrom) => {
          await opts().saveEntry(text, durationSec, promptId, jobId, clientKey, subject, ownerUid, addressee ?? null, mergedFrom);
          opts().resolvePendingTranscription(jobId);
        },
        onFailed: (jobId, error) => void opts().failPendingTranscription(jobId, error),
        onOffline: (jobId) => void opts().markOfflineTranscription(jobId),
        onPaused: (jobId) => void opts().markPausedTranscription(jobId),
        onAudioUploaded: async (storagePath, durationSec, promptId, jobId, subject, ownerUid, addressee) => {
          await opts().submitAudioEntry(storagePath, durationSec, promptId, jobId, subject, ownerUid, addressee ?? null);
          opts().resolvePendingTranscription(jobId);
        },
        onAlreadySubmitted: async (jobId) => {
          await opts().reloadEntries();
          opts().resolvePendingTranscription(jobId);
        },
        currentUid: () => opts().currentUid() as string | null,
      };
      configureTranscription(callbacks);
    }, []);
    return {
      isRecording: false,
      duration: 0,
      partialTranscript: '',
      error: null,
      hint: null,
      adoptedStartPending: false,
      audioLevel: { current: null },
      handleMic: jest.fn(),
      stop: jest.fn(),
      clearStatus: () => {},
    };
  },
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: 'ready' }, retry: jest.fn() }),
}));
jest.mock('../../../services/eyesClosedMode', () => ({ isEyesClosedRecordingEnabled: () => false }));
jest.mock('../../PaywallView', () => ({
  PaywallView: () => {
    const { Text: MockText } = require('react-native');
    return <MockText>Paywall</MockText>;
  },
}));
jest.mock('../RecordModal', () => ({ RecordModal: () => null }));
jest.mock('../RecordingSheet', () => ({ RecordingSheet: () => null }));

/** The paywall's visibility, as everything outside the provider can read it. */
function Probe() {
  const { handoffBlocked } = useRecording();
  return <Text testID="handoff-blocked">{String(handoffBlocked)}</Text>;
}

/** The refusal as the admit paths throw it: supabase-js's error through fromPostgrestError. */
const refused = () => fromPostgrestError({ message: 'trial_exhausted', code: 'P0001', details: null, hint: null });

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !condition(); i += 1) {
    await act(async () => {
      await flush();
    });
  }
  // The condition's source in the failure, so a case that stalls says where.
  expect({ until: condition.toString(), met: condition() }).toEqual({ until: condition.toString(), met: true });
}

/** Enough turns for a drain the test expects to stay parked, to show it would not move. */
async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await act(async () => {
      await flush();
    });
  }
}

/** Move the clock on, letting each wait's admit run before the next wait is timed. */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

function persistedJobs(): { jobId: string }[] {
  return JSON.parse(mockStorage.get(QUEUE_KEY) ?? '[]');
}

const paywallShown = () => screen.queryByText('Paywall') !== null;

type Path = 'short' | 'long';
/** The store action this path admits through: submit_entry for a short take, submit_audio_entry for a long one. */
const admitFor = (path: Path) => (path === 'short' ? mockStore.addEntry : mockStore.submitAudioEntry);

const tree = () => (
  <RecordingProvider>
    <Probe />
  </RecordingProvider>
);

/** One take already on disk from an earlier session. The startup sweep drains it on mount. */
async function mountWithQueuedTake(path: Path, extra: Record<string, unknown> = {}): Promise<void> {
  mockStorage.set(
    QUEUE_KEY,
    JSON.stringify([
      { jobId: '1', wavUri: WAV, durationSec: path === 'short' ? 20 : 600, promptId: null, createdAt: 1000, uid: 'u1', ...extra },
    ]),
  );
  await render(tree());
}

/**
 * The queue, the startup sweep and the worker are module state in recording.ts, shared by every
 * case in this file. Put back as a fresh launch finds them, so each case's mount runs the sweep.
 */
function resetQueueRuntime(): void {
  Object.assign(queueRuntime, {
    queueState: initialQueueState(),
    persistedJobs: [],
    transcriptionSeq: 0,
    transcribeInFlight: false,
    transcriptionCallbacks: null,
    startupPromise: null,
    discardsInFlight: new Map(),
    mergedOwners: [],
    mergedOwnersChain: Promise.resolve(true),
    consentWaiting: new Set(),
    stopConsentListener: null,
    persistChain: Promise.resolve(),
    persistedJobsUnreadable: false,
    persistedJobsLoaded: false,
    wavListingUnreadable: false,
    mergedOwnersUnreadable: false,
    reconnectSub: null,
    retryTimer: null,
    workerJob: null,
  });
}

beforeEach(() => {
  resetQueueRuntime();
  jest.clearAllMocks();
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask'] });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockStorage.clear();
  mockIsPro = true;
  mockRefreshEntitlement.mockReset().mockImplementation(async () => mockIsPro);
  mockDeleteAsync.mockResolvedValue(undefined);
  mockUploadAsync.mockResolvedValue({ status: 200 });
  mockTranscribe.mockResolvedValue(TRANSCRIPT);
  mockDeleteEntryAudio.mockResolvedValue(undefined);
  mockStore.addEntry.mockReset();
  mockStore.submitAudioEntry.mockReset();
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each<Path>(['short', 'long'])('a %s take refused with trial_exhausted', (path) => {
  it('with the entitlement on the device: no paywall, the upload kept, admitted once the server has the purchase', async () => {
    const admit = admitFor(path);
    admit.mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused()).mockResolvedValueOnce('entry-1');
    await mountWithQueuedTake(path);
    await until(() => admit.mock.calls.length === 1);

    await advance(PURCHASE_SYNC_RETRY_DELAYS_MS[0]);
    expect(admit).toHaveBeenCalledTimes(2);
    await advance(PURCHASE_SYNC_RETRY_DELAYS_MS[1]);
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);

    expect(admit).toHaveBeenCalledTimes(3);
    // The same take every time: the same transcript and client key, or the same object.
    const sameTake = (call: unknown[]) => JSON.stringify([...call.slice(0, 3), (call[3] as { clientKey?: string }).clientKey]);
    expect(new Set(admit.mock.calls.map(sameTake)).size).toBe(1);
    if (path === 'long') expect(admit.mock.calls[0][0]).toBe(OBJECT_PATH);
    else expect(admit.mock.calls[0][0]).toBe(TRANSCRIPT);
    expect(paywallShown()).toBe(false);
    expect(screen.getByTestId('handoff-blocked')).toHaveTextContent('false');
    expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(mockStore.failPendingTranscription).not.toHaveBeenCalled();
    expect(mockStore.resolvePendingTranscription).toHaveBeenCalledWith('1');
    // Transcribed or uploaded once: the waits re-run the admit, never the take.
    expect(path === 'short' ? mockTranscribe : mockUploadAsync).toHaveBeenCalledTimes(1);
    await until(() => persistedJobs().length === 0);
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV, { idempotent: true });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('with the entitlement, still refused after every wait: no paywall, a failed card with Retry, the recording kept', async () => {
    const admit = admitFor(path);
    admit.mockRejectedValue(refused());
    await mountWithQueuedTake(path);
    await until(() => admit.mock.calls.length === 1);

    await advance(TOTAL_WAIT_MS - 1);
    expect(mockStore.failPendingTranscription).not.toHaveBeenCalled();
    await advance(1);
    await until(() => mockStore.failPendingTranscription.mock.calls.length === 1);

    expect(mockStore.failPendingTranscription).toHaveBeenCalledWith('1', PURCHASE_UNCONFIRMED_MESSAGE);
    expect(admit).toHaveBeenCalledTimes(PURCHASE_SYNC_RETRY_DELAYS_MS.length + 1);
    // Asked once, at the first refusal; the waits after it read the device.
    expect(mockRefreshEntitlement).toHaveBeenCalledTimes(1);
    expect(paywallShown()).toBe(false);
    // The last refusal proves no entry references the long take's object, and Retry uploads the
    // WAV afresh, so the object goes rather than being orphaned. The WAV and the record stay.
    if (path === 'long') expect(mockDeleteEntryAudio).toHaveBeenCalledWith(OBJECT_PATH);
    else expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(mockDeleteAsync).not.toHaveBeenCalled();
    expect(persistedJobs().map((j) => j.jobId)).toEqual(['1']);
    // Reported, unlike the gate: a paying user who cannot save is a webhook someone should look at.
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockCapture.mock.calls[0][0]).toBeInstanceOf(PurchaseUnconfirmedError);

    // Retry, once the server has the purchase, admits the take from the WAV it kept.
    admit.mockReset().mockResolvedValue('entry-1');
    await act(async () => {
      await expect(retryTranscription('1')).resolves.toBe('retrying');
    });
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(paywallShown()).toBe(false);
    // A fresh upload for the long take, since the first object went.
    if (path === 'long') expect(mockUploadAsync).toHaveBeenCalledTimes(2);
    await until(() => persistedJobs().length === 0);
  });

  // The device's isPro is RevenueCat's cached answer, refreshed only at launch, sign-in, purchase,
  // restore and on Settings. A subscription that lapsed or moved to another account since can
  // still read as held, and waiting on it would end on "still being confirmed" instead of the
  // paywall. RevenueCat is asked afresh at the first refusal, and its answer decides.
  it('with a stale entitlement RevenueCat no longer confirms: the paywall at once, no wait', async () => {
    mockRefreshEntitlement.mockResolvedValue(false);
    const admit = admitFor(path);
    admit.mockRejectedValue(refused());
    await mountWithQueuedTake(path);
    await until(() => mockStore.failPendingTranscription.mock.calls.length === 1);

    expect(mockRefreshEntitlement).toHaveBeenCalledTimes(1);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(paywallShown()).toBe(true);
    expect(mockStore.failPendingTranscription).toHaveBeenCalledWith('1', STORE_TRIAL_SAVE_GATE_MESSAGE);
    expect(mockCapture).not.toHaveBeenCalled();
    await advance(TOTAL_WAIT_MS);
    expect(admit).toHaveBeenCalledTimes(1);
  });

  it('with RevenueCat unreachable at the refusal: the device\'s entitlement decides, and the take waits', async () => {
    mockRefreshEntitlement.mockRejectedValue(new Error('offline'));
    const admit = admitFor(path);
    admit.mockRejectedValueOnce(refused()).mockResolvedValueOnce('entry-1');
    await mountWithQueuedTake(path);
    await until(() => admit.mock.calls.length === 1);

    await advance(PURCHASE_SYNC_RETRY_DELAYS_MS[0]);
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(admit).toHaveBeenCalledTimes(2);
    expect(paywallShown()).toBe(false);
    expect(mockStore.failPendingTranscription).not.toHaveBeenCalled();
  });

  // The entitlement is read when the server refuses, not when the take entered the drain.
  // RevenueCat is unreachable here, so the device's isPro, current as of the refusal, decides.
  it('with the purchase landing on the device while the take is in the drain: waits, as for an entitled take', async () => {
    mockIsPro = false;
    mockRefreshEntitlement.mockRejectedValue(new Error('offline'));
    const admit = admitFor(path);
    let refuse: (e: Error) => void = () => {};
    admit
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { refuse = reject; }))
      .mockResolvedValueOnce('entry-1');
    await mountWithQueuedTake(path);
    await until(() => admit.mock.calls.length === 1);

    mockIsPro = true;
    await screen.rerender(tree());
    await act(async () => refuse(refused()));
    await advance(PURCHASE_SYNC_RETRY_DELAYS_MS[0]);
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);

    expect(admit).toHaveBeenCalledTimes(2);
    expect(paywallShown()).toBe(false);
    expect(mockStore.failPendingTranscription).not.toHaveBeenCalled();
  });

  // The refresh at the first refusal updates the device's isPro, and the refusals after it read
  // that, not the value the take started with.
  it('with the refresh confirming a purchase the device had not seen: later refusals keep waiting', async () => {
    mockIsPro = false;
    mockRefreshEntitlement.mockImplementation(async () => {
      mockIsPro = true;
      return true;
    });
    const admit = admitFor(path);
    admit.mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused()).mockResolvedValueOnce('entry-1');
    await mountWithQueuedTake(path);
    await until(() => mockRefreshEntitlement.mock.calls.length === 1);
    // What setCustomerInfo does in the real provider once the fresh answer lands.
    await screen.rerender(tree());

    await advance(PURCHASE_SYNC_RETRY_DELAYS_MS[0]);
    expect(admit).toHaveBeenCalledTimes(2);
    await advance(PURCHASE_SYNC_RETRY_DELAYS_MS[1]);
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);

    expect(admit).toHaveBeenCalledTimes(3);
    expect(mockRefreshEntitlement).toHaveBeenCalledTimes(1);
    expect(paywallShown()).toBe(false);
    expect(mockStore.failPendingTranscription).not.toHaveBeenCalled();
  });

  it('without the entitlement: the paywall, once, and the failed card as before', async () => {
    mockIsPro = false;
    const admit = admitFor(path);
    admit.mockRejectedValue(refused());
    await mountWithQueuedTake(path);
    await until(() => mockStore.failPendingTranscription.mock.calls.length === 1);

    expect(admit).toHaveBeenCalledTimes(1);
    expect(paywallShown()).toBe(true);
    expect(mockStore.failPendingTranscription).toHaveBeenCalledWith('1', STORE_TRIAL_SAVE_GATE_MESSAGE);
    // The refusal proves no entry references the object, so the long take's upload goes. The WAV
    // and the record stay for Retry after subscribing.
    if (path === 'long') expect(mockDeleteEntryAudio).toHaveBeenCalledWith(OBJECT_PATH);
    else expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(mockDeleteAsync).not.toHaveBeenCalled();
    expect(persistedJobs().map((j) => j.jobId)).toEqual(['1']);
    // An expected gate, not a fault.
    expect(mockCapture).not.toHaveBeenCalled();

    await advance(TOTAL_WAIT_MS);
    expect(admit).toHaveBeenCalledTimes(1);
  });
});

// A Retry puts the take back in the wait, and the user can discard it there. The discard aborts
// the worker's signal and waits for the worker to let go before deleting anything, so a wait that
// ignored the signal held the discard for the rest of the schedule, then admitted the take anyway:
// an entry for a recording the user had thrown away, admitted against an object being cleaned up.
describe.each<Path>(['short', 'long'])('a %s take discarded while it waits for the purchase', (path) => {
  it('lets go at once: no further admit, no entry, no paywall, no card back, the WAV and record gone', async () => {
    const admit = admitFor(path);
    admit.mockRejectedValue(refused());
    await mountWithQueuedTake(path);
    await until(() => admit.mock.calls.length === 1);
    await advance(TOTAL_WAIT_MS);
    await until(() => mockStore.failPendingTranscription.mock.calls.length === 1);
    const firstAttemptAdmits = PURCHASE_SYNC_RETRY_DELAYS_MS.length + 1;
    expect(admit).toHaveBeenCalledTimes(firstAttemptAdmits);
    // The first attempt's own ending, which the discard below must add nothing to.
    const reportsBefore = mockCapture.mock.calls.length;
    const objectDeletesBefore = mockDeleteEntryAudio.mock.calls.length;

    // Retry, and the server still refuses: the take is in the wait again.
    await act(async () => {
      await expect(retryTranscription('1')).resolves.toBe('retrying');
    });
    await until(() => admit.mock.calls.length === firstAttemptAdmits + 1);
    await settle();

    let outcome: string | null = null;
    await act(async () => {
      void discardTranscription('1').then((o) => {
        outcome = o;
      });
    });
    // Settled without the clock moving: the discard does not sit out the schedule.
    await until(() => outcome !== null);
    expect(outcome).toBe('discarded');

    // Nothing more happens however long the schedule would have run.
    await advance(TOTAL_WAIT_MS);
    expect(admit).toHaveBeenCalledTimes(firstAttemptAdmits + 1);
    expect(mockStore.resolvePendingTranscription).not.toHaveBeenCalled();
    expect(paywallShown()).toBe(false);
    // The first attempt's failed card only. A discard that deleted everything restores no card.
    expect(mockStore.failPendingTranscription).toHaveBeenCalledTimes(1);
    expect(mockCapture).toHaveBeenCalledTimes(reportsBefore);
    // The discard owns the WAV and the record.
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV, { idempotent: true });
    expect(persistedJobs()).toEqual([]);
    // The drain owns the Retry's fresh upload. Its last admit was a trial refusal, so no entry
    // references it, and the discard never deletes objects: it goes here, once, or nowhere.
    if (path === 'long') {
      expect(mockUploadAsync).toHaveBeenCalledTimes(2);
      expect(mockDeleteEntryAudio.mock.calls.slice(objectDeletesBefore)).toEqual([[OBJECT_PATH]]);
    } else {
      expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    }
  });

  // The first refusal asks RevenueCat afresh, and nothing in the app bounds that read. A discard
  // landing during it must neither wait on RevenueCat nor, when RevenueCat then says there is no
  // entitlement, open the paywall for the take the user threw away.
  it('while RevenueCat is being asked: lets go without its answer, and its answer sells nothing', async () => {
    mockIsPro = false;
    let answer: (entitled: boolean) => void = () => {};
    mockRefreshEntitlement.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const admit = admitFor(path);
    admit.mockRejectedValue(refused());
    await mountWithQueuedTake(path);
    await until(() => mockRefreshEntitlement.mock.calls.length === 1);
    await settle();

    let outcome: string | null = null;
    await act(async () => {
      void discardTranscription('1').then((o) => {
        outcome = o;
      });
    });
    // Settled with RevenueCat still silent and the clock where it was.
    await until(() => outcome !== null);
    expect(outcome).toBe('discarded');

    await act(async () => answer(false));
    await advance(TOTAL_WAIT_MS);
    expect(paywallShown()).toBe(false);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(mockStore.resolvePendingTranscription).not.toHaveBeenCalled();
    expect(mockStore.failPendingTranscription).not.toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalled();
    expect(mockDeleteAsync).toHaveBeenCalledWith(WAV, { idempotent: true });
    expect(persistedJobs()).toEqual([]);
    // The refusal proves no entry references the long take's object; the drain frees it, once.
    if (path === 'long') expect(mockDeleteEntryAudio.mock.calls).toEqual([[OBJECT_PATH]]);
    else expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
  });
});

// GOO-786: a letter take's addressee travels from the persisted job, through the drain and this
// provider's saves, to the store action's options, on both admit paths.
describe.each<Path>(['short', 'long'])('a %s unsent-letter take', (path) => {
  const PART_ID = '5b1c0f7e-3c1a-4c7e-9a52-0e3f4c2b8d11';
  const addressee = { kind: 'to_part', partId: PART_ID };

  it('hands its addressee to the store action, beside the subject and owner', async () => {
    const admit = admitFor(path);
    admit.mockResolvedValue('entry-1');
    await mountWithQueuedTake(path, { addressee });
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(admit.mock.calls[0][3]).toMatchObject({ addressee, subject: null, expectedUid: 'u1' });
  });

  it('hands a plain take no addressee', async () => {
    const admit = admitFor(path);
    admit.mockResolvedValue('entry-1');
    await mountWithQueuedTake(path);
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(admit.mock.calls[0][3]).toMatchObject({ addressee: null });
  });

  // GOO-787 review: never saved as a plain take behind the user's back. The card waits with a line
  // that says so, and Retry (or the next launch's requeue) saves it without the addressee.
  it('holds the take for the user once the server refuses its addressee, and Retry saves it plain', async () => {
    const admit = admitFor(path);
    admit
      .mockRejectedValueOnce(fromPostgrestError({ message: 'letter_part_not_owned', code: '42501', details: null, hint: null }))
      .mockResolvedValueOnce('entry-1');
    await mountWithQueuedTake(path, { addressee });
    await until(() => mockStore.failPendingTranscription.mock.calls.length === 1);
    expect(mockStore.failPendingTranscription).toHaveBeenCalledWith('1', LETTER_COPY.failedRecordingAddressee);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(admit.mock.calls[0][3]).toMatchObject({ addressee });
    expect(mockStore.resolvePendingTranscription).not.toHaveBeenCalled();
    expect(persistedJobs().map((j) => j.jobId)).toEqual(['1']);

    await act(async () => {
      await expect(retryTranscription('1')).resolves.toBe('retrying');
    });
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(admit).toHaveBeenCalledTimes(2);
    expect(admit.mock.calls[1][3]).toMatchObject({ addressee: null });
    expect(mockDeleteEntryAudio).not.toHaveBeenCalled();
    expect(paywallShown()).toBe(false);
    await until(() => persistedJobs().length === 0);
  });
});

// GOO-918: the drain admits a take a proven merge re-owned on the merged-from account's grant. The
// store's addEntry backstop checks the grant again, so this provider must hand it the same
// merged-from account, or the take the drain admitted would be refused and parked.
describe('a take a proven merge re-owned', () => {
  it('hands the merged-from account to addEntry beside the owner', async () => {
    mockStore.addEntry.mockResolvedValue('entry-1');
    await mountWithQueuedTake('short', { mergedFrom: 'anon-merged' });
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(mockStore.addEntry).toHaveBeenCalledTimes(1);
    expect(mockStore.addEntry.mock.calls[0][3]).toMatchObject({ expectedUid: 'u1', consentMergedFrom: 'anon-merged' });
  });

  it('hands a take recorded by its owner no merged-from account', async () => {
    mockStore.addEntry.mockResolvedValue('entry-1');
    await mountWithQueuedTake('short');
    await until(() => mockStore.resolvePendingTranscription.mock.calls.length === 1);
    expect(mockStore.addEntry.mock.calls[0][3]).toMatchObject({ expectedUid: 'u1', consentMergedFrom: undefined });
  });
});
