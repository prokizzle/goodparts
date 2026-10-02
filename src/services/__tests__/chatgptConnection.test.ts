/**
 * Settings' ChatGPT disconnect (GOO-901): revoke every grant through Auth, then record it in the
 * consent ledger, with a pending record the next load retries. Storage, Sentry, Auth and the
 * ledger RPC are mocked.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { disconnectChatGpt, flushPendingSharingRevoke, loadChatGptGrants } from '../chatgptConnection';
import { listOAuthGrants, revokeOAuthGrant, sessionUid } from '../../supabase/oauthGrants';
import { revokeConnectorSharingRpc } from '../../supabase/journal';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock('../../supabase/oauthGrants', () => ({
  listOAuthGrants: jest.fn(),
  revokeOAuthGrant: jest.fn(),
  sessionUid: jest.fn(),
}));
jest.mock('../../supabase/journal', () => ({
  ledgerFailureOf: (e: { ledgerFailure?: string }) => e.ledgerFailure ?? 'transient',
  revokeConnectorSharingRpc: jest.fn(),
}));

const PENDING_KEY = 'goodparts:chatgptDisconnectPending';
const NOW = '2026-10-02T12:00:00.000Z';
const grant = (clientId: string) => ({ clientId, clientName: 'ChatGPT', grantedAt: '2026-10-01T10:00:00Z' });
const classified = (grantFailure: string) => Object.assign(new Error(grantFailure), { grantFailure });
const ledgerFailed = (ledgerFailure: string) => Object.assign(new Error(ledgerFailure), { ledgerFailure });

const mockList = listOAuthGrants as jest.Mock;
const mockRevoke = revokeOAuthGrant as jest.Mock;
const mockSessionUid = sessionUid as jest.Mock;
const mockLedger = revokeConnectorSharingRpc as jest.Mock;

function pending(): Record<string, string> {
  return JSON.parse(mockStore.get(PENDING_KEY) ?? '{}') as Record<string, string>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  jest.useFakeTimers({ now: new Date(NOW), doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
  mockSessionUid.mockResolvedValue('u1');
  mockList.mockResolvedValue([grant('c1')]);
  mockRevoke.mockResolvedValue('revoked');
  mockLedger.mockResolvedValue(1);
});

afterEach(() => jest.useRealTimers());

describe('disconnectChatGpt', () => {
  it('revokes every grant through Auth, then records it in the ledger, sending no device time', async () => {
    mockList.mockResolvedValue([grant('c1'), grant('c2')]);

    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');

    expect(mockRevoke.mock.calls).toEqual([['c1'], ['c2']]);
    // The server reads the cutoff from Auth's own revoke time; a slow or fast device clock
    // cannot leave a row live or close a later one.
    expect(mockLedger.mock.calls).toEqual([['u1']]);
    expect(mockRevoke.mock.invocationCallOrder[1]).toBeLessThan(mockLedger.mock.invocationCallOrder[0]);
    expect(pending()).toEqual({});
  });

  it('checks the session is still the account the screen showed before each revoke', async () => {
    mockList.mockResolvedValue([grant('c1'), grant('c2')]);
    await disconnectChatGpt('u1');
    expect(mockSessionUid).toHaveBeenCalledTimes(3);
    expect(mockSessionUid.mock.invocationCallOrder[2]).toBeLessThan(mockRevoke.mock.invocationCallOrder[1]);
  });

  it('is idempotent: nothing connected, or a grant already gone, is a success', async () => {
    mockList.mockResolvedValue([]);
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');
    expect(mockRevoke).not.toHaveBeenCalled();

    mockList.mockResolvedValue([grant('c1')]);
    mockRevoke.mockResolvedValue('no_grant');
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');
    expect(mockLedger).toHaveBeenCalledTimes(2);
  });

  it('refuses for another account and changes nothing', async () => {
    mockSessionUid.mockResolvedValue('u2');
    await expect(disconnectChatGpt('u1')).resolves.toBe('account_changed');
    expect(mockList).not.toHaveBeenCalled();
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(mockLedger).not.toHaveBeenCalled();
  });

  it('stops when the account changes between revokes, and says some were disconnected', async () => {
    mockList.mockResolvedValue([grant('c1'), grant('c2')]);
    mockSessionUid.mockResolvedValueOnce('u1').mockResolvedValueOnce('u1').mockResolvedValueOnce('u2');
    await expect(disconnectChatGpt('u1')).resolves.toBe('partial');
    expect(mockRevoke.mock.calls).toEqual([['c1']]);
    expect(mockLedger).not.toHaveBeenCalled();
  });

  it('fails without a change when the list or the session cannot be read', async () => {
    mockList.mockRejectedValue(classified('transient'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('failed');
    expect(Sentry.captureException).not.toHaveBeenCalled();

    mockSessionUid.mockRejectedValue(new Error('No Supabase session'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('failed');
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(mockLedger).not.toHaveBeenCalled();
  });

  it('fails when every revoke fails, and is partial when only some do; neither touches the ledger', async () => {
    mockRevoke.mockRejectedValue(classified('transient'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('failed');

    mockList.mockResolvedValue([grant('c1'), grant('c2')]);
    mockRevoke.mockReset().mockResolvedValueOnce('revoked').mockRejectedValueOnce(classified('session'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('partial');
    expect(mockLedger).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('says nothing was disconnected when the account changes before the first revoke', async () => {
    mockSessionUid.mockResolvedValueOnce('u1').mockResolvedValueOnce('u2');
    await expect(disconnectChatGpt('u1')).resolves.toBe('account_changed');
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('reports a revoke that threw something that is not an error', async () => {
    mockRevoke.mockRejectedValue('boom');
    await expect(disconnectChatGpt('u1')).resolves.toBe('failed');
    expect(Sentry.captureException).toHaveBeenCalledWith('boom', { tags: { flow: 'chatgptDisconnect', step: 'revoke' } });
  });

  it('reports an unexpected revoke failure', async () => {
    mockRevoke.mockRejectedValue(new Error('unreadable'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('failed');
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'chatgptDisconnect', step: 'revoke' },
    });
  });

  it('keeps the revoke pending, unreported, when the ledger cannot record it yet: access is still stopped', async () => {
    mockLedger.mockRejectedValue(ledgerFailed('transient'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected_unrecorded');
    expect(pending()).toEqual({ u1: NOW });

    // A bundle ahead of its migration: expected for the window, so no Sentry event per load.
    mockLedger.mockRejectedValue(ledgerFailed('missing_rpc'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected_unrecorded');
    expect(pending()).toEqual({ u1: NOW });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports once and drops the record when the ledger refuses it for good', async () => {
    mockLedger.mockRejectedValue(ledgerFailed('rejected'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');
    expect(pending()).toEqual({});
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'chatgptDisconnect', step: 'ledger' },
    });
  });

  it('warns when the ledger stamped nothing after a grant was revoked, and not when none was', async () => {
    mockLedger.mockResolvedValue(0);
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith('chatgpt_disconnect_ledger_stamped_nothing', {
      level: 'warning',
      tags: { flow: 'chatgptDisconnect', step: 'ledger' },
      extra: { revoked: 1 },
    });

    mockList.mockResolvedValue([]);
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
  });

  it('still records the revoke when the pending note cannot be stored', async () => {
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('disk full'));
    await expect(disconnectChatGpt('u1')).resolves.toBe('disconnected');
    expect(mockLedger).toHaveBeenCalledWith('u1');
  });
});

describe('flushPendingSharingRevoke', () => {
  it('sends a pending revoke, without its device time, and clears it', async () => {
    mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T09:00:00.000Z', u2: '2026-10-02T09:30:00.000Z' }));
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('recorded');
    expect(mockLedger.mock.calls).toEqual([['u1']]);
    expect(pending()).toEqual({ u2: '2026-10-02T09:30:00.000Z' });
  });

  it('does nothing without a pending revoke for that account', async () => {
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('none');
    expect(mockLedger).not.toHaveBeenCalled();
  });

  it('keeps it pending, unreported, when the ledger fails again or is not deployed yet', async () => {
    mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T09:00:00.000Z' }));
    for (const failure of ['transient', 'missing_rpc']) {
      mockLedger.mockRejectedValueOnce(ledgerFailed(failure));
      await expect(flushPendingSharingRevoke('u1')).resolves.toBe('pending');
      expect(pending()).toEqual({ u1: '2026-10-02T09:00:00.000Z' });
    }
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports and drops a pending revoke the ledger refuses for good, so it is not retried forever', async () => {
    mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T09:00:00.000Z' }));
    mockLedger.mockRejectedValue(ledgerFailed('withdrawn'));
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('dropped');
    expect(pending()).toEqual({});
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('none');
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('keeps a later revoke recorded while the earlier one was sending', async () => {
    mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T09:00:00.000Z' }));
    mockLedger.mockImplementationOnce(async () => {
      mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T11:00:00.000Z' }));
      return 1;
    });
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('recorded');
    expect(pending()).toEqual({ u1: '2026-10-02T11:00:00.000Z' });
  });

  it('reads unreadable storage as nothing pending', async () => {
    jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('locked'));
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('none');
  });

  it('reports when the cleared record cannot be stored, and still counts it recorded', async () => {
    mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T09:00:00.000Z' }));
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('disk full'));
    await expect(flushPendingSharingRevoke('u1')).resolves.toBe('recorded');
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'chatgptDisconnect', step: 'pending' },
    });
  });
});

describe('loadChatGptGrants', () => {
  it('lists the account’s grants and retries a pending revoke first', async () => {
    mockStore.set(PENDING_KEY, JSON.stringify({ u1: '2026-10-02T09:00:00.000Z' }));
    await expect(loadChatGptGrants('u1')).resolves.toEqual([grant('c1')]);
    expect(mockLedger).toHaveBeenCalledWith('u1');
  });

  it('refuses to show another account’s connection', async () => {
    mockSessionUid.mockResolvedValue('u2');
    const error = await loadChatGptGrants('u1').catch((e: unknown) => e);
    expect(error).toEqual(expect.objectContaining({ message: 'session_mismatch', accountChanged: true }));
    expect(mockList).not.toHaveBeenCalled();
  });
});
