/**
 * The consent ledger's outbox and restore (GOO-893), over the real preference store with storage
 * and the ledger RPCs mocked.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  awaitCollectionGrantRecord,
  flushConsentOutbox,
  GRANT_RECORD_DEADLINE_MS,
  resetConsentLedgerForTests,
  syncConsentLedger,
} from '../consentLedger';
import { CLOUD_DISCLOSURE_SHA256 } from '../consentLedgerState';
import {
  cachedTranscriptionPreference,
  loadTranscriptionPreference,
  saveCloudConsent,
} from '../transcriptionPreference';
import {
  CLOUD_CONSENT_VERSION,
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  serializeTranscriptionPreference,
  type CloudConsentGrant,
} from '../transcriptionPreferenceState';
import { activeProcessingWithdrawals, grantConsentRpc, loadAnalyticsRevokeMarker, myConsents } from '../../supabase/journal';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
let mockForeground: ((state: string) => void) | null = null;
const mockForegroundRemove = jest.fn();
jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  return Object.create(native, {
    AppState: {
      value: {
        addEventListener: (_event: string, listener: (state: string) => void) => {
          mockForeground = listener;
          return { remove: mockForegroundRemove };
        },
      },
    },
  });
});
const mockSetAnalyticsAccount = jest.fn();
const mockApplyAnalyticsLedger = jest.fn();
jest.mock('../analyticsConsent', () => ({
  setAnalyticsConsentAccount: (uid: string | null) => mockSetAnalyticsAccount(uid),
  applyLedgerAnalyticsConsent: (uid: string, ledger: unknown) => mockApplyAnalyticsLedger(uid, ledger),
}));
const mockRestoreAnalytics = jest.fn(async (_uid: string) => {});
const mockSendAnalytics = jest.fn(async (_uid: string, _hooks: unknown) => {});
jest.mock('../analyticsLedgerOutbox', () => ({
  restoreAnalyticsIntent: (uid: string) => mockRestoreAnalytics(uid),
  sendAnalyticsIntent: (uid: string, hooks: unknown) => mockSendAnalytics(uid, hooks),
}));
jest.mock('../../supabase/journal', () => ({
  grantConsentRpc: jest.fn(),
  myConsents: jest.fn(),
  activeProcessingWithdrawals: jest.fn(),
  loadAnalyticsRevokeMarker: jest.fn(),
  ledgerFailureOf: (e: unknown) => (e as { ledgerFailure?: string } | null)?.ledgerFailure ?? 'transient',
}));

const V = CLOUD_CONSENT_VERSION;
const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;
const mockGrant = grantConsentRpc as jest.Mock;
const mockMine = myConsents as jest.Mock;
const mockWithdrawals = activeProcessingWithdrawals as jest.Mock;
const mockMarker = loadAnalyticsRevokeMarker as jest.Mock;

let disk: string | null = null;
const failure = (ledgerFailure: string) => Object.assign(new Error(ledgerFailure), { ledgerFailure });
const receipt = (overrides: Record<string, unknown> = {}) => ({
  id: 1, kind: 'collection', app: 'goodparts', version: V,
  grantedAt: '2026-10-02T01:00:00Z', revokedAt: null, carried: false, ...overrides,
});

async function store(consents: Record<string, CloudConsentGrant>) {
  disk = serializeTranscriptionPreference({ ...DEFAULT_TRANSCRIPTION_PREFERENCE, cloudConsents: consents });
  await loadTranscriptionPreference();
}

const grantOf = (uid: string) => cachedTranscriptionPreference().cloudConsents[uid];

beforeEach(async () => {
  jest.clearAllMocks();
  resetConsentLedgerForTests();
  disk = null;
  getItem.mockImplementation(async () => disk);
  setItem.mockImplementation(async (_key: string, value: string) => { disk = value; });
  mockGrant.mockResolvedValue(receipt());
  mockMine.mockResolvedValue([]);
  mockWithdrawals.mockResolvedValue([]);
  mockMarker.mockResolvedValue(null);
  await store({});
});

describe('flushConsentOutbox', () => {
  it('does nothing without an account', async () => {
    await store({ u1: { at: 5, version: V } });
    await flushConsentOutbox(null);
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('sends the account\'s unacknowledged grant and marks it acknowledged', async () => {
    const at = Date.parse('2026-10-02T01:00:00Z');
    await store({ u1: { at, version: V, channel: 'app_onboarding' } });
    await flushConsentOutbox('u1');
    expect(mockGrant).toHaveBeenCalledWith({
      kind: 'collection',
      version: V,
      disclosureSha256: CLOUD_DISCLOSURE_SHA256,
      channel: 'app_onboarding',
      clientKey: `cloud:${V}:${at}`,
      grantedAt: '2026-10-02T01:00:00.000Z',
    }, 'u1');
    expect(grantOf('u1')).toEqual({ at, version: V, channel: 'app_onboarding', recorded: true });
    expect(JSON.parse(disk as string).cloudConsents.u1.recorded).toBe(true);
  });

  it('sends a grant an older bundle wrote as a backfill', async () => {
    await store({ u1: { at: 5, version: V } });
    await flushConsentOutbox('u1');
    expect(mockGrant.mock.calls[0][0].channel).toBe('device_backfill');
  });

  it('sends nothing for an acknowledged grant, another account\'s grant or none', async () => {
    await store({ u1: { at: 5, version: V, recorded: true }, u2: { at: 6, version: V } });
    await flushConsentOutbox('u1');
    await flushConsentOutbox('u3');
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('drops the grant when the receipt shows it was revoked since', async () => {
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockResolvedValue(receipt({ revokedAt: '2026-10-03T00:00:00Z' }));
    await flushConsentOutbox('u1');
    expect(grantOf('u1')).toBeUndefined();
  });

  it('drops the grant when a withdrawal is in force', async () => {
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockRejectedValue(failure('withdrawn'));
    await flushConsentOutbox('u1');
    expect(grantOf('u1')).toBeUndefined();
    expect(captureException).not.toHaveBeenCalled();
  });

  it('keeps the grant on an old server, reports that once, and stops calling until the account changes', async () => {
    await store({ u1: { at: 5, version: V }, u2: { at: 6, version: V } });
    mockGrant.mockRejectedValue(failure('missing_rpc'));
    await flushConsentOutbox('u1');
    await flushConsentOutbox('u1');
    expect(mockGrant).toHaveBeenCalledTimes(1);
    expect(grantOf('u1')).toEqual({ at: 5, version: V });
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException.mock.calls[0][1]).toEqual({ tags: { flow: 'consentLedger', reason: 'missing_rpc' } });
    // An account change is a fresh look: the backend may have shipped since.
    mockMine.mockResolvedValue([]);
    mockGrant.mockResolvedValue(receipt());
    await syncConsentLedger('u2');
    expect(mockMine).toHaveBeenCalledWith('u2');
    expect(mockGrant).toHaveBeenCalledTimes(2);
    expect(grantOf('u2')).toEqual({ at: 6, version: V, recorded: true });
  });

  it('drops a backfilled grant the server refuses because a later withdrawal superseded it', async () => {
    // Withdrawn and reinstated since the grant was given: the server refuses a grant older than
    // the withdrawal with the same marker as an active one, and the person is asked again.
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockRejectedValue(failure('withdrawn'));
    await flushConsentOutbox('u1');
    expect(mockGrant.mock.calls[0][0].channel).toBe('device_backfill');
    expect(grantOf('u1')).toBeUndefined();
    expect(captureException).not.toHaveBeenCalled();
  });

  it('keeps and reports a grant the server refuses as a release bug, never blocking on it', async () => {
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockRejectedValue(failure('rejected'));
    await flushConsentOutbox('u1');
    expect(grantOf('u1')).toEqual({ at: 5, version: V });
    expect(captureException.mock.calls[0][1]).toEqual({ tags: { flow: 'consentLedger', reason: 'rejected' } });
  });

  it('keeps the grant quietly on a transient failure, for the next trigger', async () => {
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockRejectedValue(new Error('Network request failed'));
    await flushConsentOutbox('u1');
    expect(grantOf('u1')).toEqual({ at: 5, version: V });
    expect(captureException).not.toHaveBeenCalled();
  });

  it('joins a request for the same account that has not started yet', async () => {
    await store({ u1: { at: 5, version: V } });
    let release: () => void = () => {};
    mockGrant.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(receipt()); }));
    const first = flushConsentOutbox('u1');
    const second = flushConsentOutbox('u1');
    const third = flushConsentOutbox('u1');
    expect(third).toBe(second);
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all([first, second, third]);
    // The second run found the grant already acknowledged.
    expect(mockGrant).toHaveBeenCalledTimes(1);
  });

  it('queues a different account behind, without joining it', async () => {
    await store({ u1: { at: 5, version: V }, u2: { at: 6, version: V } });
    const first = flushConsentOutbox('u1');
    const second = flushConsentOutbox('u2');
    expect(second).not.toBe(first);
    await Promise.all([first, second]);
    expect(mockGrant.mock.calls.map(([, uid]) => uid)).toEqual(['u1', 'u2']);
  });
});

describe('awaitCollectionGrantRecord (GOO-1020)', () => {
  afterEach(() => { jest.useRealTimers(); });

  it('records the grant and resolves, without sending analytics', async () => {
    await store({ u1: { at: 5, version: V } });
    await awaitCollectionGrantRecord('u1');
    expect(grantOf('u1')).toEqual({ at: 5, version: V, recorded: true });
    expect(mockSendAnalytics).not.toHaveBeenCalled();
  });

  it('gives up at the deadline when the collection request stalls, leaving the grant unrecorded', async () => {
    jest.useFakeTimers();
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockImplementation(() => new Promise(() => {}));
    let resolved = false;
    const waiting = awaitCollectionGrantRecord('u1').then(() => { resolved = true; });
    await jest.advanceTimersByTimeAsync(GRANT_RECORD_DEADLINE_MS - 1);
    expect(resolved).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await waiting;
    expect(grantOf('u1')).toEqual({ at: 5, version: V });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('resolves as soon as the grant lands, though an analytics send queued ahead of it stalls', async () => {
    jest.useFakeTimers();
    await store({ u1: { at: 5, version: V } });
    mockSendAnalytics.mockImplementationOnce(() => new Promise(() => {}));
    void flushConsentOutbox('u1'); // the watcher's flush: the grant, then analytics, which never answers
    await awaitCollectionGrantRecord('u1');
    expect(grantOf('u1')).toEqual({ at: 5, version: V, recorded: true });
    expect(mockSendAnalytics).toHaveBeenCalledTimes(1); // the flush's own, never the wait's
    expect(jest.getTimerCount()).toBe(0); // the deadline was cleared, not run down
  });

  it('ignores a preference write that leaves the grant unrecorded', async () => {
    jest.useFakeTimers();
    await store({ u1: { at: 5, version: V } });
    mockGrant.mockImplementation(() => new Promise(() => {}));
    let resolved = false;
    const waiting = awaitCollectionGrantRecord('u1').then(() => { resolved = true; });
    await saveCloudConsent('u2', 7, 'app_record_prompt');
    await jest.advanceTimersByTimeAsync(0);
    expect(resolved).toBe(false);
    await jest.advanceTimersByTimeAsync(GRANT_RECORD_DEADLINE_MS);
    await waiting;
  });
});

describe('syncConsentLedger', () => {
  it('does nothing without an account', async () => {
    await syncConsentLedger(undefined);
    expect(mockMine).not.toHaveBeenCalled();
  });

  it('restores a live grant for the current disclosure after a reinstall', async () => {
    mockMine.mockResolvedValue([receipt()]);
    await syncConsentLedger('u1');
    expect(mockMine).toHaveBeenCalledWith('u1');
    expect(mockWithdrawals).toHaveBeenCalledWith('u1');
    expect(grantOf('u1')).toEqual({ at: Date.parse('2026-10-02T01:00:00Z'), version: V, recorded: true });
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('binds a grant no account holds yet before reconciling, so a server revoke reaches it', async () => {
    // RecordingProvider binds and syncs without awaiting either: the restore must not read the
    // account's grant before the bind has assigned it, or a stale grant survives and is sent.
    disk = serializeTranscriptionPreference({
      ...DEFAULT_TRANSCRIPTION_PREFERENCE,
      unboundCloudConsent: { at: Date.parse('2026-10-02T01:00:00Z'), version: V },
    });
    await loadTranscriptionPreference();
    mockMine.mockResolvedValue([receipt({ revokedAt: '2026-10-03T00:00:00Z' })]);
    await syncConsentLedger('u1');
    expect(grantOf('u1')).toBeUndefined();
    expect(cachedTranscriptionPreference().unboundCloudConsent).toBeNull();
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('drops the device grant while collection is withdrawn', async () => {
    await store({ u1: { at: 5, version: V } });
    mockWithdrawals.mockResolvedValue([
      { scope: 'collection', requestedAt: 'x', requestedBy: 'u1', effectiveAt: null, reinstatedAt: null },
    ]);
    await syncConsentLedger('u1');
    expect(grantOf('u1')).toBeUndefined();
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('keeps the device grant on an old server, reports it once, and calls nothing more that session', async () => {
    await store({ u1: { at: 5, version: V } });
    mockMine.mockRejectedValue(failure('missing_rpc'));
    mockGrant.mockRejectedValue(failure('missing_rpc'));
    await syncConsentLedger('u1');
    await syncConsentLedger('u1');
    await flushConsentOutbox('u1');
    expect(grantOf('u1')).toEqual({ at: 5, version: V });
    expect(mockMine).toHaveBeenCalledTimes(1);
    expect(mockGrant).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('reconciles again whenever the app returns to the foreground', async () => {
    // Withdrawn and reinstated on another device while this one stayed resident: the next
    // foreground drops the acknowledged grant the server no longer holds live.
    await store({ u1: { at: 5, version: V, recorded: true } });
    mockMine.mockResolvedValue([receipt()]);
    await syncConsentLedger('u1');
    expect(grantOf('u1')?.recorded).toBe(true);
    mockMine.mockResolvedValue([receipt({ revokedAt: '2026-10-03T00:00:00Z' })]);
    mockForeground?.('background');
    await new Promise((r) => setTimeout(r, 0));
    expect(mockMine).toHaveBeenCalledTimes(1);
    mockForeground?.('active');
    await new Promise((r) => setTimeout(r, 0));
    await syncConsentLedger('u1');
    expect(mockMine).toHaveBeenCalledTimes(3);
    expect(grantOf('u1')).toBeUndefined();
  });

  it('stops listening for the foreground when reset', async () => {
    await syncConsentLedger('u1');
    mockForegroundRemove.mockClear();
    resetConsentLedgerForTests();
    expect(mockForegroundRemove).toHaveBeenCalledTimes(1);
  });

  it('reports a restore it could not complete, once', async () => {
    mockWithdrawals.mockRejectedValue(new Error('offline'));
    await syncConsentLedger('u1');
    await syncConsentLedger('u1');
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException.mock.calls[0][1]).toEqual({ tags: { flow: 'consentLedger', reason: 'restore' } });
  });

  it('does not report a restore that lost its connection (GOO-968)', async () => {
    mockWithdrawals.mockRejectedValue(
      new Error('Error: fetch failed: UnexpectedException: The network connection was lost. [details]'),
    );
    await syncConsentLedger('u1');
    mockMine.mockRejectedValue(new TypeError('Network request failed'));
    await syncConsentLedger('u1');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('still reports a TypeError that is not a dropped connection (GOO-968)', async () => {
    mockWithdrawals.mockRejectedValue(new TypeError("Cannot read properties of undefined (reading 'x')"));
    await syncConsentLedger('u1');
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('sends each grant that lands afterwards for the account synced last', async () => {
    await syncConsentLedger('u1');
    await syncConsentLedger('u2');
    await saveCloudConsent('u2', 7, 'app_record_prompt');
    await new Promise((r) => setTimeout(r, 0));
    await flushConsentOutbox('u2');
    expect(mockGrant).toHaveBeenCalledTimes(1);
    expect(mockGrant.mock.calls[0][0].channel).toBe('app_record_prompt');
    expect(mockGrant.mock.calls[0][1]).toBe('u2');
  });
});

describe('analytics consent (GOO-776)', () => {
  const analyticsRow = { ...receipt(), id: 9, kind: 'analytics', version: 'v1' };

  it('has no account to grant for without a uid', async () => {
    await syncConsentLedger(null);
    expect(mockSetAnalyticsAccount).toHaveBeenLastCalledWith(null);
    expect(mockApplyAnalyticsLedger).not.toHaveBeenCalled();
  });

  it('names the account before reading, then hands the ledger’s rows to the gate', async () => {
    mockMine.mockResolvedValue([analyticsRow]);
    await syncConsentLedger('u1');
    expect(mockSetAnalyticsAccount).toHaveBeenCalledWith('u1');
    expect(mockApplyAnalyticsLedger).toHaveBeenCalledWith('u1', { rows: [analyticsRow], processingWithdrawn: false, revokeMarker: null });
    expect(mockSetAnalyticsAccount.mock.invocationCallOrder[0]).toBeLessThan(
      mockApplyAnalyticsLedger.mock.invocationCallOrder[0],
    );
  });

  // GOO-1015: the off marker is read with the rows, so a grant made now can say which revokes it saw.
  it('hands the gate the account\'s analytics off marker with the rows', async () => {
    mockMarker.mockResolvedValue('2026-10-09T10:00:00.123456+00:00');
    await syncConsentLedger('u1');
    expect(mockMarker).toHaveBeenCalledWith('u1');
    expect(mockApplyAnalyticsLedger).toHaveBeenLastCalledWith('u1', {
      rows: [], processingWithdrawn: false, revokeMarker: '2026-10-09T10:00:00.123456+00:00',
    });
  });

  it('still reads the ledger when the marker cannot be read, claiming nothing about it', async () => {
    mockMarker.mockRejectedValue(new Error('offline'));
    await syncConsentLedger('u1');
    expect(mockApplyAnalyticsLedger).toHaveBeenLastCalledWith('u1', { rows: [], processingWithdrawn: false });
  });

  it('counts a withdrawal of either scope, but not a reinstated one', async () => {
    mockWithdrawals.mockResolvedValue([
      { scope: 'sharing', requestedAt: 'x', requestedBy: 'u1', effectiveAt: null, reinstatedAt: null },
    ]);
    await syncConsentLedger('u1');
    expect(mockApplyAnalyticsLedger).toHaveBeenLastCalledWith('u1', { rows: [], processingWithdrawn: true, revokeMarker: null });

    mockWithdrawals.mockResolvedValue([
      { scope: 'collection', requestedAt: 'x', requestedBy: 'u1', effectiveAt: null, reinstatedAt: 'y' },
    ]);
    await syncConsentLedger('u1');
    expect(mockApplyAnalyticsLedger).toHaveBeenLastCalledWith('u1', { rows: [], processingWithdrawn: false, revokeMarker: null });
  });

  it('forgets the watched account on sign-out, so a foreground does not pick it back up', async () => {
    await syncConsentLedger('u1');
    await syncConsentLedger(null);
    mockSetAnalyticsAccount.mockClear();
    mockMine.mockClear();

    mockForeground?.('active');
    await new Promise((r) => setTimeout(r, 0));

    expect(mockSetAnalyticsAccount.mock.calls).toEqual([[null]]);
    expect(mockMine).not.toHaveBeenCalled();
  });

  it('fails closed when the ledger cannot be read', async () => {
    mockMine.mockRejectedValue(new Error('offline'));
    await syncConsentLedger('u1');
    expect(mockApplyAnalyticsLedger).toHaveBeenLastCalledWith('u1', null);
  });
});

describe('the analytics answer\'s outbox (GOO-969)', () => {
  it('restores the analytics intent before the gate reads the ledger, then sends it after the cloud grant', async () => {
    await store({ u1: { at: 5, version: V } });
    await syncConsentLedger('u1');
    expect(mockRestoreAnalytics).toHaveBeenCalledWith('u1');
    expect(mockRestoreAnalytics.mock.invocationCallOrder[0]).toBeLessThan(
      mockApplyAnalyticsLedger.mock.invocationCallOrder[0],
    );
    expect(mockSendAnalytics).toHaveBeenCalledWith('u1', expect.anything());
    expect(mockGrant.mock.invocationCallOrder[0]).toBeLessThan(mockSendAnalytics.mock.invocationCallOrder[0]);
  });

  it('reports a refused analytics answer once, as the cloud grant\'s are', async () => {
    mockSendAnalytics.mockImplementation(async (_uid, hooks) => {
      const { report } = hooks as { report: (failure: string, error: unknown) => void };
      report('rejected', new Error('disclosure_mismatch'));
      report('rejected', new Error('disclosure_mismatch'));
    });
    await flushConsentOutbox('u1');
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException.mock.calls[0][1]).toEqual({ tags: { flow: 'consentLedger', reason: 'rejected' } });
  });

  it('stops sending analytics answers once a backend without the ledger answered', async () => {
    mockSendAnalytics.mockImplementationOnce(async (_uid, hooks) => {
      (hooks as { onMissing: (error: unknown) => void }).onMissing(failure('missing_rpc'));
    });
    await flushConsentOutbox('u1');
    await flushConsentOutbox('u1');
    expect(mockSendAnalytics).toHaveBeenCalledTimes(1);
  });
});
