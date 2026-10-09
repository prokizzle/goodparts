import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  ANALYTICS_LEDGER_WAIT_MS,
  analyticsClaimAskFor,
  grantAnalyticsConsent,
  markAnalyticsClaimAsked,
  pendingAnalyticsIntent,
  revokeAnalyticsConsent,
} from '../analyticsConsentActions';
import { loadAnalyticsIntents, resetAnalyticsIntentStoreForTests } from '../analyticsIntentStore';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';
import { analyticsClaimAskDue, analyticsRevokeSeenAt, analyticsRevokesSeen, setAnalyticsRevokePending } from '../analyticsConsent';
import { syncConsentLedger } from '../consentLedger';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../analyticsConsent', () => ({
  analyticsClaimAskDue: jest.fn(() => null),
  analyticsRevokesSeen: jest.fn(() => ({ ids: [], latestAt: null })),
  analyticsRevokeSeenAt: jest.fn(() => undefined),
  setAnalyticsRevokePending: jest.fn(),
}));
jest.mock('../consentLedger', () => ({ syncConsentLedger: jest.fn(async () => {}) }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const mockSync = syncConsentLedger as jest.Mock;
const mockAskDue = analyticsClaimAskDue as jest.Mock;
const mockSeen = analyticsRevokesSeen as jest.Mock;
let disk: string | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  resetAnalyticsIntentStoreForTests();
  disk = null;
  getItem.mockImplementation(async () => disk);
  setItem.mockImplementation(async (_key: string, value: string) => {
    disk = value;
  });
  mockSync.mockImplementation(async () => {});
  mockAskDue.mockReturnValue(null);
  mockSeen.mockReturnValue({ ids: [], latestAt: null });
});

describe('grantAnalyticsConsent', () => {
  it('stores the grant for the account, ends any pending revoke, then waits for the ledger sync', async () => {
    await expect(grantAnalyticsConsent('u1', 'app_onboarding', 42)).resolves.toBe(true);
    await expect(pendingAnalyticsIntent('u1')).resolves.toEqual({
      kind: 'grant', at: 42, version: ANALYTICS_CONSENT_VERSION, channel: 'app_onboarding', seenRevokes: [],
    });
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false);
    expect(mockSync).toHaveBeenCalledWith('u1');
  });

  // GOO-1015: the grant carries the newest revoke instant its maker had seen, for the server check.
  it('carries the newest revoke instant the ledger answer showed, and none when it did not say', async () => {
    (analyticsRevokeSeenAt as jest.Mock).mockReturnValue(120);
    await grantAnalyticsConsent('u1', 'app_settings', 42);
    expect(analyticsRevokeSeenAt).toHaveBeenCalledWith('u1');
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ seenRevokeAt: 120 });
    (analyticsRevokeSeenAt as jest.Mock).mockReturnValue(undefined);
    await grantAnalyticsConsent('u1', 'app_settings', 43);
    await expect(pendingAnalyticsIntent('u1')).resolves.not.toHaveProperty('seenRevokeAt');
  });

  it('is stamped after the latest revoke it has seen, and carries which revokes those were', async () => {
    mockSeen.mockReturnValue({ ids: [3, 5], latestAt: 100 });
    await grantAnalyticsConsent('u1', 'app_settings', 42);
    expect(mockSeen).toHaveBeenCalledWith('u1');
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ at: 101, seenRevokes: [3, 5] });
  });

  it('waits behind its own unrecorded revoke, crediting none of the rows it may stamp', async () => {
    mockSeen.mockReturnValue({ ids: [3], latestAt: 100 });
    await revokeAnalyticsConsent('u1', 200);
    await grantAnalyticsConsent('u1', 'app_settings', 300);
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ at: 300, seenRevokes: [3], afterRevokes: [200] });
  });

  it('turned off again, is a new off under its own key, sent after that revoke', async () => {
    await revokeAnalyticsConsent('u1', 200);
    await grantAnalyticsConsent('u1', 'app_settings', 300);
    await revokeAnalyticsConsent('u1', 400);
    await expect(pendingAnalyticsIntent('u1')).resolves.toEqual({ kind: 'revoke', at: 400, afterRevokes: [200] });
  });

  it("is stamped after the last revoke the server told this device it recorded, row or not", async () => {
    disk = JSON.stringify({ v: 1, intents: {}, claimAsked: [], revokedAt: { u1: 1000 } });
    mockSeen.mockReturnValue({ ids: [], latestAt: 400 });
    await grantAnalyticsConsent('u1', 'app_settings', 42);
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ at: 1001 });
  });

  it('keeps its own time when that is already later than every revoke seen', async () => {
    mockSeen.mockReturnValue({ ids: [3], latestAt: 100 });
    await grantAnalyticsConsent('u1', 'app_settings', 500);
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ at: 500, seenRevokes: [3] });
  });

  it('keeps a grant made with no account unbound, for the first account synced', async () => {
    await grantAnalyticsConsent(null, 'app_onboarding', 7);
    expect((await loadAnalyticsIntents()).intents['']).toMatchObject({ kind: 'grant', at: 7 });
    expect(setAnalyticsRevokePending).not.toHaveBeenCalled();
    expect(mockSync).toHaveBeenCalledWith(null);
  });

  it('uses the time it was called by default', async () => {
    const before = Date.now();
    await grantAnalyticsConsent('u1', 'app_settings');
    const intent = await pendingAnalyticsIntent('u1');
    expect(intent?.at).toBeGreaterThanOrEqual(before);
  });

  it('moves on after the deadline when the ledger is slow; the send carries on', async () => {
    jest.useFakeTimers();
    mockSync.mockImplementation(() => new Promise<void>(() => {}));
    let settled = false;
    const granted = grantAnalyticsConsent('u1', 'app_onboarding', 1).then((saved) => {
      settled = true;
      return saved;
    });
    await jest.advanceTimersByTimeAsync(ANALYTICS_LEDGER_WAIT_MS - 1);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(granted).resolves.toBe(true);
  });

  it('reports a grant storage could not keep, and sends nothing', async () => {
    setItem.mockRejectedValueOnce(new Error('full'));
    await expect(grantAnalyticsConsent('u1', 'app_settings', 1)).resolves.toBe(false);
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'analyticsConsent', step: 'grant' },
    });
    expect(mockSync).not.toHaveBeenCalled();
  });
});

describe('revokeAnalyticsConsent', () => {
  it('stops capture before storing anything, then stores the revoke and syncs', async () => {
    setItem.mockImplementationOnce(async (_key: string, value: string) => {
      expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true);
      disk = value;
    });
    await expect(revokeAnalyticsConsent('u1', 9)).resolves.toBe(true);
    await expect(pendingAnalyticsIntent('u1')).resolves.toEqual({ kind: 'revoke', at: 9 });
    expect(mockSync).toHaveBeenCalledWith('u1');
  });

  it('keeps capture stopped and reports when storage fails', async () => {
    setItem.mockRejectedValueOnce(new Error('full'));
    await expect(revokeAnalyticsConsent('u1')).resolves.toBe(false);
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true);
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'analyticsConsent', step: 'revoke' },
    });
  });
});

describe('the ask after a claim', () => {
  it('is for the account the gate names, until it has been asked', async () => {
    await expect(analyticsClaimAskFor()).resolves.toBeNull();
    mockAskDue.mockReturnValue('u1');
    await expect(analyticsClaimAskFor()).resolves.toBe('u1');
    await markAnalyticsClaimAsked('u1');
    await expect(analyticsClaimAskFor()).resolves.toBeNull();
  });

  it('is not asked of an account whose own answer is still on its way to the ledger', async () => {
    mockAskDue.mockReturnValue('u1');
    mockSync.mockImplementation(async () => {});
    await revokeAnalyticsConsent('u1', 3);
    await expect(analyticsClaimAskFor()).resolves.toBeNull();
  });

  it('reports a marker storage could not keep, without throwing', async () => {
    setItem.mockRejectedValueOnce(new Error('full'));
    await expect(markAnalyticsClaimAsked('u1')).resolves.toBeUndefined();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'analyticsConsent', step: 'claimAsked' },
    });
  });
});
