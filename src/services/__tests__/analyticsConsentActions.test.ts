import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  ANALYTICS_LEDGER_WAIT_MS,
  analyticsClaimAskFor,
  analyticsRegrantAskFor,
  declineAnalyticsConsent,
  grantAnalyticsConsent,
  markAnalyticsClaimAsked,
  pendingAnalyticsIntent,
  revokeAnalyticsConsent,
} from '../analyticsConsentActions';
import { loadAnalyticsIntents, resetAnalyticsIntentStoreForTests, updateAnalyticsIntents } from '../analyticsIntentStore';
import { UNBOUND, withAnalyticsIntent } from '../analyticsIntentState';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';
import {
  analyticsClaimAskDue,
  analyticsGrantMayExist,
  analyticsRegrantAskDue,
  analyticsRevokeSeenAt,
  analyticsRevokesSeen,
  setAnalyticsRevokePending,
} from '../analyticsConsent';
import { syncConsentLedger } from '../consentLedger';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../analyticsConsent', () => ({
  analyticsClaimAskDue: jest.fn(() => null),
  analyticsGrantMayExist: jest.fn(() => false),
  analyticsRegrantAskDue: jest.fn(() => null),
  analyticsRevokesSeen: jest.fn(() => ({ ids: [], latestAt: null })),
  analyticsRevokeSeenAt: jest.fn(() => undefined),
  setAnalyticsRevokePending: jest.fn(),
}));
jest.mock('../consentLedger', () => ({ syncConsentLedger: jest.fn(async () => {}) }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const mockSync = syncConsentLedger as jest.Mock;
const mockAskDue = analyticsClaimAskDue as jest.Mock;
const mockRegrantDue = analyticsRegrantAskDue as jest.Mock;
const mockSeen = analyticsRevokesSeen as jest.Mock;
const mockMayExist = analyticsGrantMayExist as jest.Mock;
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
  mockRegrantDue.mockReturnValue(null);
  mockSeen.mockReturnValue({ ids: [], latestAt: null });
  mockMayExist.mockReturnValue(false);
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

describe('the ask after a new analytics text (GOO-1102)', () => {
  it('is for the account the gate names', async () => {
    await expect(analyticsRegrantAskFor()).resolves.toBeNull();
    mockRegrantDue.mockReturnValue('u1');
    await expect(analyticsRegrantAskFor()).resolves.toBe('u1');
  });

  it('is not asked of an account whose own answer is still on its way to the ledger', async () => {
    mockRegrantDue.mockReturnValue('u1');
    mockSync.mockImplementation(async () => {});
    await grantAnalyticsConsent('u1', 'app_settings', 3);
    await expect(analyticsRegrantAskFor()).resolves.toBeNull();
  });
});

describe('pending answers of an earlier analytics text (GOO-1102)', () => {
  const old = { kind: 'grant', at: 3, version: '2026-10-08', channel: 'app_settings' } as const;

  it('are no answer: not pending, and hiding neither ask', async () => {
    await updateAnalyticsIntents((state) => withAnalyticsIntent(state, 'u1', old));
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    mockAskDue.mockReturnValue('u1');
    mockRegrantDue.mockReturnValue('u1');
    await expect(analyticsClaimAskFor()).resolves.toBe('u1');
    await expect(analyticsRegrantAskFor()).resolves.toBe('u1');
  });
});

describe('declineAnalyticsConsent (onboarding Not now, GOO-1102)', () => {
  const revoked = () => (setAnalyticsRevokePending as jest.Mock).mock.calls.filter(([, pending]) => pending);

  it('records nothing when nothing can be in force', async () => {
    await expect(declineAnalyticsConsent('u1')).resolves.toBe(true);
    expect(mockMayExist).toHaveBeenCalledWith('u1');
    expect(revoked()).toEqual([]);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('revokes, stopping capture before it resolves, when a grant may be in force', async () => {
    mockMayExist.mockReturnValue(true);
    await expect(declineAnalyticsConsent('u1')).resolves.toBe(true);
    expect(revoked()).toEqual([['u1', true]]);
    // Stored before it resolves; the ledger sync goes on unwaited.
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ kind: 'revoke' });
    expect(mockSync).toHaveBeenCalledWith('u1');
  });

  it('revokes a grant of this text still on its way, though the ledger shows none', async () => {
    await grantAnalyticsConsent('u1', 'app_onboarding', 3);
    await declineAnalyticsConsent('u1');
    expect(revoked()).toEqual([['u1', true]]);
  });

  it('revokes when storage cannot say whether a grant is on its way', async () => {
    getItem.mockRejectedValue(new Error('disk'));
    await declineAnalyticsConsent('u1');
    expect(revoked()).toEqual([['u1', true]]);
  });

  it('with no account yet, drops only the unbound grant of this text', async () => {
    await grantAnalyticsConsent(null, 'app_onboarding', 3);
    await updateAnalyticsIntents((state) => withAnalyticsIntent(state, 'u2', { kind: 'revoke', at: 4 }));
    await expect(declineAnalyticsConsent(null)).resolves.toBe(true);
    const state = await loadAnalyticsIntents();
    expect(state.intents[UNBOUND]).toBeUndefined();
    expect(state.intents.u2).toEqual({ kind: 'revoke', at: 4 });
    expect(revoked()).toEqual([]);
    await declineAnalyticsConsent(null);
    expect((await loadAnalyticsIntents()).intents.u2).toEqual({ kind: 'revoke', at: 4 });
  });

  // GOO-1102 review: a grant left stored could be bound and sent later, after the refusal.
  it('resolves false when the revoke cannot be stored, capture still stopped', async () => {
    await grantAnalyticsConsent('u1', 'app_onboarding', 3);
    setItem.mockRejectedValueOnce(new Error('full'));
    await expect(declineAnalyticsConsent('u1')).resolves.toBe(false);
    expect(revoked()).toEqual([['u1', true]]);
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ kind: 'grant' });
  });

  it('with no account yet, resolves false and reports storage it could not update', async () => {
    await grantAnalyticsConsent(null, 'app_onboarding', 3);
    setItem.mockRejectedValueOnce(new Error('full'));
    await expect(declineAnalyticsConsent(null)).resolves.toBe(false);
    await expect(pendingAnalyticsIntent(UNBOUND)).resolves.toMatchObject({ kind: 'grant' });
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'analyticsConsent', step: 'decline' } });
  });
});
