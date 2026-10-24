/**
 * A queued cloud take drains only under its owner's consent for the current disclosure, driven
 * through recording.ts and transcriptionPreference.ts together (GOO-654).
 *
 * Bumping CLOUD_CONSENT_VERSION invalidates every stored grant, so a take queued before the update
 * reaches the drain with no current consent. It used to fail there; it now waits like an offline
 * take does, and drains once consent is given. Consent is per account: the owner stamped on the take
 * decides, not whoever else has consented on the device, and a take re-owned by a proven merge also
 * carries the consent of the anonymous account that recorded it. Only the native and network edges
 * are mocked; the queue, persistence, consent store and drain run for real, as in
 * recordingDiscardRace.test.ts.
 */
import type { TranscriptionCallbacks } from '../recording';
import { CLOUD_CONSENT_VERSION } from '../transcriptionPreferenceState';
import { TranscribeOwnershipMismatchError } from '../transcription/cloudAssemblyAI';

const QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
const PREFERENCE_KEY = 'goodparts:transcriptionPreference';
const MERGED_OWNERS_KEY = 'goodparts.transcriptionQueue.mergedOwners.v1';
const wavFor = (jobId: string) => `file:///docs/whisper/recording-${jobId}.wav`;
const WAV = wavFor('1');
const current = (at: number) => ({ at, version: CLOUD_CONSENT_VERSION });

const mockStore = new Map<string, string>();
const mockGetItem = jest.fn();
const mockFlushConsentOutbox = jest.fn();
const mockSetItem = jest.fn();
const mockDeleteAsync = jest.fn();
const mockGetInfoAsync = jest.fn();
const mockReadDirectoryAsync = jest.fn();
const mockUploadAsync = jest.fn();
const mockPrepare = jest.fn();
const mockTranscribe = jest.fn();
const mockCreateUploadUrl = jest.fn();
const mockAddNetworkStateListener = jest.fn();
const mockBreadcrumb = jest.fn();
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
  getNetworkStateAsync: async () => ({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: (...args: unknown[]) => mockAddNetworkStateListener(...args),
}));
// Virtual: whisper.rn's package exports do not expose the root import recording.ts uses.
jest.mock('whisper.rn', () => ({ initWhisper: () => Promise.reject(new Error('not in tests')) }), { virtual: true });
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({}));
jest.mock('@sentry/react-native', () => ({
  captureException: () => {},
  addBreadcrumb: (...args: unknown[]) => mockBreadcrumb(...args),
}));
jest.mock('../sentry', () => ({ addAppBreadcrumb: () => {} }));
// Each take also sends its owner's unacknowledged grant to the consent ledger (GOO-893). That
// read is the ledger's, covered in consentLedger.test.ts; this suite counts the drain's own.
jest.mock('../consentLedger', () => ({ flushConsentOutbox: (uid: string) => mockFlushConsentOutbox(uid) }));
jest.mock('../audioFocus', () => ({
  abandonRecordingFocus: () => {},
  requestRecordingFocus: () => {},
  subscribeAudioFocusChange: () => () => {},
}));
jest.mock('../../supabase/journal', () => ({
  createEntryAudioUploadUrl: (...args: unknown[]) => mockCreateUploadUrl(...args),
  deleteEntryAudio: () => Promise.resolve(),
  // The collection grant also asks the withdrawal authority (GOO-918); none is in force here.
  activeProcessingWithdrawals: () => Promise.resolve([]),
}));
// The cloud engine, so the drain never touches whisper's model download. Routed through a mock
// function (default: always cloud) rather than a hardcoded return so one test can make the first
// resolution disagree with later ones, simulating a preference hydration landing mid-gate.
jest.mock('../transcription/registry', () => ({ activeTranscriberId: () => mockActiveTranscriberId() }));
jest.mock('../transcription/cloudAssemblyAI', () => {
  // recording.ts checks `instanceof TranscribeOwnershipMismatchError` against the class it
  // imports from this module, so the mock exports its own — not jest.requireActual's, which
  // would pull in the real module (and its `supabase/config` import) with no mock for it here.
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
type Preference = typeof import('../transcriptionPreference');

interface Harness {
  rec: Recording;
  pref: Preference;
  cb: jest.Mocked<TranscriptionCallbacks>;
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

function callbacks(uid: string): jest.Mocked<TranscriptionCallbacks> {
  return {
    onPending: jest.fn(),
    onTranscribed: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onTranscribed']>>(async () => {}),
    onFailed: jest.fn(),
    onOffline: jest.fn(), onPaused: jest.fn(),
    onAudioUploaded: jest.fn<Promise<void>, Parameters<TranscriptionCallbacks['onAudioUploaded']>>(async () => {}),
    onAlreadySubmitted: jest.fn<Promise<void>, [jobId: string]>(async () => {}),
    currentUid: jest.fn(() => uid),
  };
}

function storedQueue(): Array<Record<string, unknown>> {
  return JSON.parse(mockStore.get(QUEUE_KEY) ?? 'null');
}

function preferenceReads(): number {
  return mockGetItem.mock.calls.filter(([key]) => key === PREFERENCE_KEY).length;
}

function take(jobId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { jobId, wavUri: wavFor(jobId), durationSec: 30, promptId: null, createdAt: 1000, uid: 'u1', ...overrides };
}

/** Consent already stored, in the per-account shape. */
function storeConsents(cloudConsents: Record<string, { at: number; version: string }>): void {
  mockStore.set(PREFERENCE_KEY, JSON.stringify({ choice: null, cloudConsents }));
}

/** A fresh recording.ts, with `takes` already queued, started for the live account `uid`. */
async function launch(takes: Array<Record<string, unknown>>, uid = 'u1'): Promise<Harness> {
  mockStore.set(QUEUE_KEY, JSON.stringify(takes));
  mockReadDirectoryAsync.mockResolvedValue(takes.map((queued) => `recording-${String(queued.jobId)}.wav`));
  let rec!: Recording;
  let pref!: Preference;
  jest.isolateModules(() => {
    rec = require('../recording');
    pref = require('../transcriptionPreference');
  });
  const cb = callbacks(uid);
  rec.configureTranscription(cb);
  await until(() => preferenceReads() > 0);
  await settleAll();
  return { rec, pref, cb };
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
  mockTranscribe.mockResolvedValue('I feel sad today, again');
  mockUploadAsync.mockResolvedValue({ status: 200 });
  mockCreateUploadUrl.mockResolvedValue({ path: 'u1/1-1000.wav', signedUrl: 'https://storage.test/upload' });
  mockAddNetworkStateListener.mockReturnValue({ remove: () => {} });
  mockActiveTranscriberId.mockReturnValue('cloudAssemblyAI');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a queued cloud take with no current consent (finding 1: park until re-consent)', () => {
  // 30 s transcribes in the request, 180 s uploads the audio: both legs send it off the device.
  it.each([30, 180])('waits at launch instead of failing: %s-second take', async (durationSec) => {
    // A grant for an older disclosure, as every device holds right after the version bump.
    mockStore.set(PREFERENCE_KEY, JSON.stringify({ choice: null, cloudConsents: { u1: { at: 5, version: 'old' } } }));
    const { cb } = await launch([take('1', { durationSec, networkAttempts: 1 })]);

    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockCreateUploadUrl).not.toHaveBeenCalled();
    expect(mockUploadAsync).not.toHaveBeenCalled();
    expect(mockPrepare).not.toHaveBeenCalled();
    expect(cb.onFailed).not.toHaveBeenCalled();
    expect(cb.onOffline).not.toHaveBeenCalled();
    // The parked take advertises the action that can release it.
    expect(cb.onPending).toHaveBeenLastCalledWith('1', durationSec, null, 1000, 'consent', null);
    // Audio and record kept, and the network retry budget untouched.
    expect(mockDeleteAsync).not.toHaveBeenCalled();
    expect(storedQueue()).toEqual([expect.objectContaining({ jobId: '1', wavUri: WAV, networkAttempts: 1 })]);
  });

  it('is checked once and then left alone, not retried in a loop', async () => {
    await launch([take('1')]);
    await settleAll();
    expect(preferenceReads()).toBe(1);
    expect(mockFlushConsentOutbox).toHaveBeenCalledTimes(1);
    expect(mockAddNetworkStateListener).not.toHaveBeenCalled();
  });

  it('leaves a breadcrumb that names no account and no content', async () => {
    await launch([take('1')]);
    expect(mockBreadcrumb).toHaveBeenCalledWith({
      category: 'transcription',
      level: 'info',
      message: 'take waiting for cloud consent',
      data: { jobId: '1' },
    });
  });

  it('drains once its owner consents to the current disclosure', async () => {
    const { pref, cb } = await launch([take('1')]);
    await pref.saveCloudConsent('u1', 5, 'app_settings');
    await until(() => cb.onTranscribed.mock.calls.length === 1);
    expect(mockTranscribe).toHaveBeenCalledWith(WAV, expect.anything());
    expect(cb.onPending).toHaveBeenLastCalledWith('1', 30, null, 1000, 'transcribing', null);
    expect(cb.onFailed).not.toHaveBeenCalled();
    await until(() => storedQueue().length === 0);
  });

  it('keeps the consent card and audio when saving consent fails', async () => {
    const { pref, cb } = await launch([take('1')]);
    mockSetItem.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(pref.saveCloudConsent('u1', 5, 'app_settings')).resolves.toBe(false);
    await settleAll();
    expect(cb.onPending).toHaveBeenLastCalledWith('1', 30, null, 1000, 'consent', null);
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockUploadAsync).not.toHaveBeenCalled();
    expect(mockDeleteAsync).not.toHaveBeenCalled();
    expect(storedQueue()).toHaveLength(1);
  });

  it('uploads a long take once its owner consents', async () => {
    const { pref, cb } = await launch([take('1', { durationSec: 180 })]);
    await pref.saveCloudChoiceWithConsent('u1', 5, 'app_settings');
    await until(() => cb.onAudioUploaded.mock.calls.length === 1);
    expect(mockUploadAsync).toHaveBeenCalledTimes(1);
    expect(cb.onFailed).not.toHaveBeenCalled();
  });

  it('does not re-queue anything on a grant when no take is waiting', async () => {
    storeConsents({ u1: current(5) });
    const { pref, cb } = await launch([take('1')]);
    await until(() => cb.onTranscribed.mock.calls.length === 1);
    await pref.saveCloudConsent('u1', 6, 'app_settings');
    await settleAll();
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
  });

  it('waits on Retry of a take that failed for another reason, without failing it again', async () => {
    storeConsents({ u1: { at: 5, version: CLOUD_CONSENT_VERSION } });
    mockTranscribe.mockRejectedValueOnce(new Error('bad audio'));
    const { rec, pref, cb } = await launch([take('1')]);
    await until(() => cb.onFailed.mock.calls.length === 1);

    // The disclosure changed under it: the stored grant no longer covers the take.
    storeConsents({ u1: { at: 5, version: 'old' } });
    await expect(rec.retryTranscription('1')).resolves.toBe('retrying');
    await settleAll();
    expect(cb.onFailed).toHaveBeenCalledTimes(1);
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    await pref.saveCloudConsent('u1', 6, 'app_settings');
    await until(() => cb.onTranscribed.mock.calls.length === 1);
  });

  it('does not resume a waiting take while it is being discarded', async () => {
    const { rec, pref, cb } = await launch([take('1')]);
    const discarding = rec.discardTranscription('1');
    await pref.saveCloudConsent('u1', 5, 'app_settings');
    await expect(discarding).resolves.toBe('discarded');
    await settleAll();
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(cb.onTranscribed).not.toHaveBeenCalled();
  });
});

describe('consent belongs to the account that owns the take (finding 2: per account)', () => {
  it('waits when only a different account on the device has consented', async () => {
    storeConsents({ u2: current(5) });
    const { cb } = await launch([take('1')]);
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(cb.onFailed).not.toHaveBeenCalled();
  });

  it('is not released by another account consenting', async () => {
    const { pref, cb } = await launch([take('1')]);
    await pref.saveCloudConsent('u2', 5, 'app_settings');
    await settleAll();
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(cb.onFailed).not.toHaveBeenCalled();
  });

  it('leaves a waiting take to its owner when a different account is live at the grant', async () => {
    const { rec, pref, cb } = await launch([take('1')]);
    cb.currentUid.mockReturnValue('u2');
    await pref.saveCloudConsent('u1', 5, 'app_settings');
    await settleAll();
    expect(mockTranscribe).not.toHaveBeenCalled();

    // Its owner comes back: the session resume re-checks it, and the owner's consent is current.
    cb.currentUid.mockReturnValue('u1');
    await rec.resumeTranscriptionForSession();
    await until(() => cb.onTranscribed.mock.calls.length === 1);
  });

  // Migration: a device-wide grant from the build before per-account consent belongs to the
  // account signed in at the first launch after the update (RecordingProvider binds it).
  it('drains once a current device-wide grant is bound to the owner', async () => {
    mockStore.set(
      PREFERENCE_KEY,
      JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 5, cloudConsentVersion: CLOUD_CONSENT_VERSION }),
    );
    const { pref, cb } = await launch([take('1')]);
    expect(mockTranscribe).not.toHaveBeenCalled();
    await pref.bindUnboundCloudConsent('u1');
    await until(() => cb.onTranscribed.mock.calls.length === 1);
  });

  it('stays parked on an outdated device-wide grant', async () => {
    mockStore.set(PREFERENCE_KEY, JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 5 }));
    const { pref, cb } = await launch([take('1')]);
    await pref.bindUnboundCloudConsent('u1');
    await settleAll();
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(cb.onFailed).not.toHaveBeenCalled();
  });

  // GOO-526: a proven merge re-owns the anonymous account's takes to the permanent one. The
  // anonymous account's consent covers the takes it recorded; the destination's own takes still
  // need the destination's consent.
  it('carries the merged anonymous account\'s consent to its re-owned takes, and only to those', async () => {
    storeConsents({ 'anon-a': current(5) });
    mockStore.set(MERGED_OWNERS_KEY, JSON.stringify([{ from: 'anon-a', to: 'u1' }]));
    const { pref, cb } = await launch([take('1', { uid: 'anon-a' }), take('2', { uid: 'u1' })]);

    await until(() => cb.onTranscribed.mock.calls.length === 1);
    await settleAll();
    expect(mockTranscribe.mock.calls.map(([uri]) => uri)).toEqual([wavFor('1')]);
    // Submitted under the account that owns it now, like any re-owned take.
    expect(cb.onTranscribed.mock.calls[0][6]).toBe('u1');
    expect(storedQueue()).toEqual([expect.objectContaining({ jobId: '2', uid: 'u1' })]);

    await pref.saveCloudConsent('u1', 6, 'app_settings');
    await until(() => cb.onTranscribed.mock.calls.length === 2);
  });

  it('parks a re-owned take whose anonymous account never consented, until the destination does', async () => {
    mockStore.set(MERGED_OWNERS_KEY, JSON.stringify([{ from: 'anon-a', to: 'u1' }]));
    const { pref, cb } = await launch([take('1', { uid: 'anon-a' })]);
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(storedQueue()).toEqual([expect.objectContaining({ uid: 'u1', mergedFrom: 'anon-a' })]);

    await pref.saveCloudConsent('u1', 6, 'app_settings');
    await until(() => cb.onTranscribed.mock.calls.length === 1);
  });
});

describe('the session can rotate while the consent read is pending (finding 3: re-check after the await)', () => {
  it('parks the job for its owner instead of transcribing or uploading it under the new session', async () => {
    // u1 holds a current grant — the consent check itself would say yes if it ran under u1.
    storeConsents({ u1: current(5) });
    let resolveRead!: (value: string | null) => void;
    const pendingRead = new Promise<string | null>((resolve) => {
      resolveRead = resolve;
    });
    // Only the consent read (PREFERENCE_KEY) is held open; every other key resolves normally.
    mockGetItem.mockImplementation((key: string) =>
      key === PREFERENCE_KEY ? pendingRead : Promise.resolve(mockStore.get(key) ?? null)
    );
    mockStore.set(QUEUE_KEY, JSON.stringify([take('1')]));
    mockReadDirectoryAsync.mockResolvedValue(['recording-1.wav']);
    let rec!: Recording;
    jest.isolateModules(() => {
      rec = require('../recording');
    });
    const cb = callbacks('u1');
    rec.configureTranscription(cb);

    // The drain has reached the consent gate and is awaiting the still-pending read.
    await until(() => mockGetItem.mock.calls.some(([key]) => key === PREFERENCE_KEY));

    // The session rotates to a different account while that read is in flight.
    cb.currentUid.mockReturnValue('u2');
    resolveRead(mockStore.get(PREFERENCE_KEY) ?? null);
    await settleAll();

    // Nothing is transcribed or uploaded for u1's job under u2, even though u1's own grant
    // would have passed the consent check.
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockUploadAsync).not.toHaveBeenCalled();
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    expect(cb.onFailed).not.toHaveBeenCalled();
    // Parked for its actual owner, not lost or failed.
    expect(storedQueue()).toEqual([expect.objectContaining({ jobId: '1', uid: 'u1' })]);

    // u1 comes back: the session resume re-admits the parked take and it drains under its own
    // still-current consent.
    cb.currentUid.mockReturnValue('u1');
    await rec.resumeTranscriptionForSession();
    await until(() => cb.onTranscribed.mock.calls.length === 1);
  });
});

describe("the live session can rotate during the cloud engine's own request setup (GOO-654: last check before the request)", () => {
  // recording.ts's own ownership gate runs BEFORE transcribe() and can pass for A. transcribe()
  // itself then awaits the WAV read and the session resolution before it would send anything —
  // the engine's own re-check right before the request is what actually catches a switch that
  // lands during one of those awaits, and it reports it as TranscribeOwnershipMismatchError
  // rather than sending. Nothing about recording.ts's own currentUid() needs to have moved yet;
  // it is the engine's re-check of the LIVE session that matters, which is exactly why this
  // is simulated at the transcribe() call, not through cb.currentUid.
  it("parks A's job instead of failing it when the engine's re-check catches a live session that is no longer A", async () => {
    storeConsents({ u1: current(5) });
    mockTranscribe.mockImplementation(async (_wavUri: string, opts: { expectedUid?: string | null }) => {
      if (opts.expectedUid === 'u1') throw new TranscribeOwnershipMismatchError();
      return 'I feel sad today, again';
    });
    const { cb } = await launch([take('1')]);
    await settleAll();

    // Nothing was invoked/resolved for A's job under B.
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    // FAIL-BEFORE / PASS-AFTER: before recording.ts recognized this error, a rejection here fell
    // through to the generic failure path (onFailed + Sentry report, job dropped as 'failed').
    // With the guard in place it is treated exactly like the drain's other ownership checks:
    // parked for its owner, never failed.
    expect(cb.onFailed).not.toHaveBeenCalled();
    expect(storedQueue()).toEqual([expect.objectContaining({ jobId: '1', uid: 'u1' })]);
    // The job's OWN recorded account was handed to the engine, not whatever else might be live.
    expect(mockTranscribe).toHaveBeenCalledWith(WAV, expect.objectContaining({ expectedUid: 'u1' }));
  });
});

describe('the active engine can change between the two gate resolutions (GOO-654 hydration race)', () => {
  // b19d7ce3 resolves the active engine once for the gates and again, below them, for
  // prepare()/transcribe(). If a preference hydration completes during one of the gate's awaits,
  // those two resolutions can disagree: the FIRST resolution (what the gates evaluated) was
  // on-device, so `if (transcriber.id === 'cloudAssemblyAI')` never ran the consent check at all,
  // while the SECOND resolution (what actually transcribes) is cloud. Unguarded, that take would
  // upload to the cloud with no consent gate ever having evaluated it — for a take whose owner
  // holds no current consent. `activeTranscriberId` here returns on-device for exactly the first
  // call (the gate-time resolution) and cloud for every call after (the post-gate resolution, and
  // the gate-time resolution on the re-evaluated pass).
  it('never transcribes or uploads to the cloud for a take whose owner has no current consent', async () => {
    mockActiveTranscriberId.mockReturnValueOnce('whisperOnDevice');
    // Not `launch()`: it waits for a consent-preference read, which is exactly the step the bug
    // this test targets can skip (the gate branches on the first, on-device resolution and never
    // reads the preference store at all). Settle turns instead and let the assertions below say
    // what actually happened.
    mockStore.set(QUEUE_KEY, JSON.stringify([take('1')]));
    mockReadDirectoryAsync.mockResolvedValue(['recording-1.wav']);
    let rec!: Recording;
    let pref!: Preference;
    jest.isolateModules(() => {
      rec = require('../recording');
      pref = require('../transcriptionPreference');
    });
    const cb = callbacks('u1');
    rec.configureTranscription(cb);
    await settleAll();

    // Nothing reached the cloud engine on the strength of a gate that ran against a different
    // engine than the one that would have done the sending.
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockUploadAsync).not.toHaveBeenCalled();
    expect(mockCreateUploadUrl).not.toHaveBeenCalled();
    expect(cb.onTranscribed).not.toHaveBeenCalled();
    expect(cb.onFailed).not.toHaveBeenCalled();
    // Parked waiting for consent, not lost: WAV and persisted record kept.
    expect(storedQueue()).toEqual([expect.objectContaining({ jobId: '1', wavUri: WAV })]);

    // And it is a real wait, not a stall: granting consent still drains it, now consistently
    // gated and sent under the cloud engine.
    await pref.saveCloudConsent('u1', 5, 'app_settings');
    await until(() => cb.onTranscribed.mock.calls.length === 1);
    expect(mockTranscribe).toHaveBeenCalledWith(WAV, expect.anything());
  });
});
