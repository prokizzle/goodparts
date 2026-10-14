/**
 * The analytics answers' outbox (GOO-969), over the real intent store with storage, the ledger
 * RPCs and the gate mocked.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { restoreAnalyticsIntent, sendAnalyticsIntent } from '../analyticsLedgerOutbox';
import { loadAnalyticsIntents, resetAnalyticsIntentStoreForTests, updateAnalyticsIntents } from '../analyticsIntentStore';
import { MAX_OWN_REVOKES, UNBOUND, withAnalyticsIntent, type AnalyticsIntent } from '../analyticsIntentState';
import { ANALYTICS_DISCLOSURE_SHA256 } from '../consentLedgerState';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';
import { grantConsentRpc, revokeAnalyticsConsentRpc } from '../../supabase/journal';
import {
  analyticsRevokeUnseen,
  noteAnalyticsGrantRecorded,
  noteAnalyticsRevoked,
  setAnalyticsRevokePending,
} from '../analyticsConsent';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  grantConsentRpc: jest.fn(),
  revokeAnalyticsConsentRpc: jest.fn(),
  ledgerFailureOf: (e: unknown) => (e as { ledgerFailure?: string } | null)?.ledgerFailure ?? 'transient',
}));
jest.mock('../analyticsConsent', () => ({
  analyticsRevokePendingGeneration: jest.fn(() => 0),
  analyticsRevokeUnseen: jest.fn(() => false),
  noteAnalyticsGrantRecorded: jest.fn(),
  noteAnalyticsRevoked: jest.fn(),
  setAnalyticsRevokePending: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const mockGrant = grantConsentRpc as jest.Mock;
const mockRevoke = revokeAnalyticsConsentRpc as jest.Mock;
const hooks = { onMissing: jest.fn(), report: jest.fn() };
const failure = (ledgerFailure: string) => Object.assign(new Error(ledgerFailure), { ledgerFailure });

const GRANT: AnalyticsIntent = { kind: 'grant', at: 1759900000000, version: ANALYTICS_CONSENT_VERSION, channel: 'app_onboarding' };
const REVOKE: AnalyticsIntent = { kind: 'revoke', at: 1759900000500 };
const AT = '2026-10-09T00:00:00.123456+00:00';
const AT_MS = Date.parse('2026-10-09T00:00:00.123Z');
const answer = (overrides: Record<string, unknown> = {}) => ({ at: AT, previousAt: null, stampedIds: [], ...overrides });
const receipt = (overrides: Record<string, unknown> = {}) => ({
  id: 3, kind: 'analytics', app: 'goodparts', version: ANALYTICS_CONSENT_VERSION,
  grantedAt: '2025-10-08T05:06:40Z', revokedAt: null, carried: false, ...overrides,
});
let disk: string | null = null;

async function store(key: string, intent: AnalyticsIntent) {
  await updateAnalyticsIntents((s) => withAnalyticsIntent(s, key, intent));
}
const intentOf = async (key: string) => (await loadAnalyticsIntents()).intents[key] ?? null;

beforeEach(() => {
  jest.clearAllMocks();
  (analyticsRevokeUnseen as jest.Mock).mockReturnValue(false);
  resetAnalyticsIntentStoreForTests();
  disk = null;
  getItem.mockImplementation(async () => disk);
  setItem.mockImplementation(async (_key: string, value: string) => {
    disk = value;
  });
});

describe('sendAnalyticsIntent: a grant', () => {
  it('sends the signed disclosure\'s version and hash under a key derived from the grant', async () => {
    await store('u1', GRANT);
    mockGrant.mockResolvedValue(receipt());

    await sendAnalyticsIntent('u1', hooks);

    expect(mockGrant).toHaveBeenCalledWith(
      {
        kind: 'analytics',
        version: ANALYTICS_CONSENT_VERSION,
        disclosureSha256: ANALYTICS_DISCLOSURE_SHA256,
        channel: 'app_onboarding',
        clientKey: `analytics:${ANALYTICS_CONSENT_VERSION}:${GRANT.at}`,
        grantedAt: new Date(GRANT.at).toISOString(),
      },
      'u1',
    );
    // The gate opens on the receipt, and the outbox is empty.
    expect(noteAnalyticsGrantRecorded).toHaveBeenCalledWith('u1', receipt());
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  // GOO-1015: the newest revoke instant the grant's maker had seen goes with it; none when unknown
  // (the call above sends no such field), 1970 for "saw none".
  it('sends the revoke instant its maker had seen, so the server refuses it past a newer one', async () => {
    await store('u1', { ...GRANT, seenRevokeAt: Date.parse('2026-10-09T10:00:00.123Z') });
    mockGrant.mockResolvedValue(receipt());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant.mock.calls[0][0]).toMatchObject({ seenRevokedAt: '2026-10-09T10:00:00.123Z' });
    mockGrant.mockClear();
    await store('u1', { ...GRANT, seenRevokeAt: 0 });
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant.mock.calls[0][0]).toMatchObject({ seenRevokedAt: '1970-01-01T00:00:00.000Z' });
  });

  it('sends nothing for an account with no answer, and never another account\'s', async () => {
    await store('u2', GRANT);
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).not.toHaveBeenCalled();
    await expect(intentOf('u2')).resolves.toEqual(GRANT);
  });

  it('keeps a newer answer given while the send was in flight', async () => {
    await store('u1', GRANT);
    mockGrant.mockImplementation(async () => {
      await store('u1', REVOKE);
      return receipt();
    });
    await sendAnalyticsIntent('u1', hooks);
    await expect(intentOf('u1')).resolves.toEqual(REVOKE);
  });

  it('drops the grant when a withdrawal refuses it: the server wins', async () => {
    await store('u1', GRANT);
    mockGrant.mockRejectedValue(failure('withdrawn'));
    await sendAnalyticsIntent('u1', hooks);
    await expect(intentOf('u1')).resolves.toBeNull();
    expect(hooks.report).not.toHaveBeenCalled();
  });

  it('settles a grant a later revoke superseded: dropped, reported, and capture stays off', async () => {
    await store('u1', GRANT);
    const error = failure('superseded');
    mockGrant.mockRejectedValue(error);

    await sendAnalyticsIntent('u1', hooks);

    // Never retried: the outbox is empty, so the next sync sends nothing.
    await expect(intentOf('u1')).resolves.toBeNull();
    // The gate never opens on it, and the account reads as revoked.
    expect(noteAnalyticsGrantRecorded).not.toHaveBeenCalled();
    expect(noteAnalyticsRevoked).toHaveBeenCalledWith('u1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), { serverInstant: false });
    expect(setAnalyticsRevokePending).not.toHaveBeenCalled();
    // Reported through the ledger's once-a-session hook.
    expect(hooks.report).toHaveBeenCalledWith('superseded', error);
    expect(hooks.onMissing).not.toHaveBeenCalled();

    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).toHaveBeenCalledTimes(1);
  });

  it('drops, unsent and unreported, a grant whose maker had not seen a revoke the ledger now shows', async () => {
    await store('u1', { ...GRANT, seenRevokes: [2] });
    (analyticsRevokeUnseen as jest.Mock).mockReturnValue(true);

    await sendAnalyticsIntent('u1', hooks);

    expect(analyticsRevokeUnseen).toHaveBeenCalledWith('u1', [2]);
    expect(mockGrant).not.toHaveBeenCalled();
    await expect(intentOf('u1')).resolves.toBeNull();
    expect(noteAnalyticsGrantRecorded).not.toHaveBeenCalled();
    expect(hooks.report).not.toHaveBeenCalled();
  });

  it('reads a grant stored without the revokes its maker saw as having seen none', async () => {
    await store('u1', GRANT);
    mockGrant.mockResolvedValue(receipt());
    await sendAnalyticsIntent('u1', hooks);
    expect(analyticsRevokeUnseen).toHaveBeenCalledWith('u1', []);
    expect(mockGrant).toHaveBeenCalledTimes(1);
  });

  it('keeps the grant on a transient failure, for the next sync', async () => {
    await store('u1', GRANT);
    mockGrant.mockRejectedValue(new Error('Network request failed'));
    await sendAnalyticsIntent('u1', hooks);
    await expect(intentOf('u1')).resolves.toEqual(GRANT);
    expect(hooks.report).not.toHaveBeenCalled();
    expect(hooks.onMissing).not.toHaveBeenCalled();
  });

  it('keeps and reports a grant the server refuses, a release bug', async () => {
    await store('u1', GRANT);
    const error = failure('rejected');
    mockGrant.mockRejectedValue(error);
    await sendAnalyticsIntent('u1', hooks);
    expect(hooks.report).toHaveBeenCalledWith('rejected', error);
    await expect(intentOf('u1')).resolves.toEqual(GRANT);
  });

  it('tells the ledger a backend without the RPC answered, and keeps the grant', async () => {
    await store('u1', GRANT);
    const error = failure('missing_rpc');
    mockGrant.mockRejectedValue(error);
    await sendAnalyticsIntent('u1', hooks);
    expect(hooks.onMissing).toHaveBeenCalledWith(error);
    await expect(intentOf('u1')).resolves.toEqual(GRANT);
  });

  it('reports a recorded send it could not clear, which a resend will find recorded', async () => {
    await store('u1', GRANT);
    mockGrant.mockResolvedValue(receipt());
    setItem.mockRejectedValueOnce(new Error('full'));
    await sendAnalyticsIntent('u1', hooks);
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'analyticsConsent', step: 'clear' },
    });
  });
});

describe('sendAnalyticsIntent: a revoke', () => {
  it('revokes in the ledger under its client key, applies the revoke, then ends the pending stop', async () => {
    await store('u1', REVOKE);
    mockRevoke.mockResolvedValue(answer());

    await sendAnalyticsIntent('u1', hooks);

    expect(mockRevoke).toHaveBeenCalledWith('u1', `analytics-revoke:${REVOKE.at}`);
    expect(noteAnalyticsRevoked).toHaveBeenCalledWith('u1', AT, { serverInstant: true });
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false);
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  it('sends the own revokes it replaced first, each under its own key, then itself under its own', async () => {
    await store('u1', { kind: 'revoke', at: REVOKE.at, afterRevokes: [7, 8] });
    mockRevoke.mockResolvedValue(answer());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockRevoke.mock.calls.map((call) => call[1])).toEqual([
      'analytics-revoke:7',
      'analytics-revoke:8',
      `analytics-revoke:${REVOKE.at}`,
    ]);
    await expect(intentOf('u1')).resolves.toBeNull();
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false);
  });

  it('keeps itself and the rest when an earlier own revoke fails, so capture stays stopped', async () => {
    await store('u1', { kind: 'revoke', at: REVOKE.at, afterRevokes: [7, 8] });
    mockRevoke.mockResolvedValueOnce(answer()).mockRejectedValueOnce(failure('transient'));
    await sendAnalyticsIntent('u1', hooks);
    expect(mockRevoke).toHaveBeenCalledTimes(2);
    await expect(intentOf('u1')).resolves.toEqual({ kind: 'revoke', at: REVOKE.at, afterRevokes: [8] });
    expect(setAnalyticsRevokePending).not.toHaveBeenCalled();
  });

  it('settles an earlier own revoke a withdrawal answers, and goes on', async () => {
    await store('u1', { kind: 'revoke', at: REVOKE.at, afterRevokes: [7] });
    mockRevoke.mockRejectedValueOnce(failure('withdrawn')).mockResolvedValueOnce(answer());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockRevoke.mock.calls.map((call) => call[1])).toEqual(['analytics-revoke:7', `analytics-revoke:${REVOKE.at}`]);
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  it('gives up for this sync when the own revokes it sent cannot be written down', async () => {
    await store('u1', { kind: 'revoke', at: REVOKE.at, afterRevokes: [7] });
    mockRevoke.mockResolvedValue(answer());
    setItem.mockRejectedValueOnce(new Error('full'));
    await sendAnalyticsIntent('u1', hooks);
    expect(mockRevoke.mock.calls.map((call) => call[1])).toEqual(['analytics-revoke:7']);
    await expect(intentOf('u1')).resolves.toEqual({ kind: 'revoke', at: REVOKE.at, afterRevokes: [7] });
  });

  it('sends at most MAX_OWN_REVOKES own revokes before itself in one sync', async () => {
    const many = Array.from({ length: MAX_OWN_REVOKES + 1 }, (_, i) => i + 1);
    disk = JSON.stringify({ v: 1, intents: { u1: { kind: 'revoke', at: REVOKE.at, afterRevokes: many } }, claimAsked: [], revokedAt: {} });
    mockRevoke.mockResolvedValue(answer());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockRevoke).toHaveBeenCalledTimes(MAX_OWN_REVOKES + 1);
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  it('stamps with the device time when the answer cannot be read, and keeps no server instant', async () => {
    await store('u1', REVOKE);
    mockRevoke.mockResolvedValue(null);
    await sendAnalyticsIntent('u1', hooks);
    expect(noteAnalyticsRevoked).toHaveBeenCalledWith('u1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), { serverInstant: false });
    expect((await loadAnalyticsIntents()).revokedAt).toEqual({});
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  it("keeps the server's instant, which a revoke that stamped no row leaves nowhere else", async () => {
    await store('u1', REVOKE);
    mockRevoke.mockResolvedValue(answer());
    await sendAnalyticsIntent('u1', hooks);
    expect((await loadAnalyticsIntents()).revokedAt).toEqual({ u1: AT_MS });
  });

  it('orders a grant that replaced it in flight after it, by what the server says it did', async () => {
    await store('u1', REVOKE);
    const later: AnalyticsIntent = { ...GRANT, at: REVOKE.at + 10, seenRevokes: [2], afterRevokes: [REVOKE.at] };
    mockRevoke.mockImplementation(async () => {
      await store('u1', later);
      return answer({ stampedIds: [5] });
    });

    await sendAnalyticsIntent('u1', hooks);

    await expect(intentOf('u1')).resolves.toEqual({ ...GRANT, at: AT_MS + 1, seenRevokes: [2, 5] });
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false);
  });

  it('reports a recorded revoke it could not clear; the next sync resends it', async () => {
    await store('u1', REVOKE);
    mockRevoke.mockResolvedValue(answer());
    setItem.mockRejectedValueOnce(new Error('full'));
    await sendAnalyticsIntent('u1', hooks);
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'analyticsConsent', step: 'clear' },
    });
  });

  it('keeps a revoke the server refuses, so capture stays stopped (fail closed)', async () => {
    await store('u1', REVOKE);
    const error = failure('rejected');
    mockRevoke.mockRejectedValue(error);
    await sendAnalyticsIntent('u1', hooks);
    expect(hooks.report).toHaveBeenCalledWith('rejected', error);
    expect(setAnalyticsRevokePending).not.toHaveBeenCalled();
    await expect(intentOf('u1')).resolves.toEqual(REVOKE);
  });

  it('ends the revoke when a withdrawal answers: nothing is left to revoke', async () => {
    await store('u1', REVOKE);
    mockRevoke.mockRejectedValue(failure('withdrawn'));
    await sendAnalyticsIntent('u1', hooks);
    await expect(intentOf('u1')).resolves.toBeNull();
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false);
  });
});

describe('sendAnalyticsIntent: a grant behind its own unrecorded revoke', () => {
  const BEHIND: AnalyticsIntent = { ...GRANT, at: REVOKE.at + 10, seenRevokes: [], afterRevokes: [REVOKE.at] };

  it('sends the revoke first under its own key, then the grant ordered after it', async () => {
    await store('u1', BEHIND);
    mockRevoke.mockResolvedValue(answer({ stampedIds: [5] }));
    mockGrant.mockResolvedValue(receipt());

    await sendAnalyticsIntent('u1', hooks);

    expect(mockRevoke).toHaveBeenCalledWith('u1', `analytics-revoke:${REVOKE.at}`);
    expect(analyticsRevokeUnseen).toHaveBeenCalledWith('u1', [5]);
    expect(mockGrant).toHaveBeenCalledWith(
      expect.objectContaining({ grantedAt: new Date(AT_MS + 1).toISOString() }),
      'u1',
    );
    expect(setAnalyticsRevokePending).not.toHaveBeenCalled();
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  it('does not move the grant past an off it never saw that the revoke replaced', async () => {
    await store('u1', { ...BEHIND, knownRevokeAt: AT_MS - 5000 });
    mockRevoke.mockResolvedValue(answer({ previousAt: '2026-10-09T00:00:00.000100+00:00' }));
    mockGrant.mockResolvedValue(receipt());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).toHaveBeenCalledWith(
      expect.objectContaining({ grantedAt: new Date(BEHIND.at).toISOString() }),
      'u1',
    );
  });

  it('reads a replaced marker it cannot parse as one it never saw', async () => {
    await store('u1', { ...BEHIND, knownRevokeAt: AT_MS });
    mockRevoke.mockResolvedValue(answer({ previousAt: 'yesterday' }));
    mockGrant.mockResolvedValue(receipt());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).toHaveBeenCalledWith(expect.objectContaining({ grantedAt: new Date(BEHIND.at).toISOString() }), 'u1');
  });

  it('keeps both, unsent grant included, when the revoke fails', async () => {
    await store('u1', BEHIND);
    const error = failure('rejected');
    mockRevoke.mockRejectedValue(error);
    await sendAnalyticsIntent('u1', hooks);
    expect(hooks.report).toHaveBeenCalledWith('rejected', error);
    expect(mockGrant).not.toHaveBeenCalled();
    await expect(intentOf('u1')).resolves.toEqual(BEHIND);
  });

  it('waits for the next sync when the recorded revoke cannot be written down', async () => {
    await store('u1', BEHIND);
    mockRevoke.mockResolvedValue(answer());
    setItem.mockRejectedValueOnce(new Error('full'));
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).not.toHaveBeenCalled();
    await expect(intentOf('u1')).resolves.toEqual(BEHIND);
  });

  it('settles the revoke when a withdrawal answers, crediting nothing, and goes on to the grant', async () => {
    await store('u1', BEHIND);
    mockRevoke.mockRejectedValue(failure('withdrawn'));
    mockGrant.mockRejectedValue(failure('withdrawn'));
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).toHaveBeenCalledWith(expect.objectContaining({ grantedAt: new Date(BEHIND.at).toISOString() }), 'u1');
    await expect(intentOf('u1')).resolves.toBeNull();
  });
});

describe('restoreAnalyticsIntent', () => {
  it('gives an unbound grant to the account, and stops nothing', async () => {
    await store(UNBOUND, GRANT);
    await restoreAnalyticsIntent('u1');
    await expect(intentOf('u1')).resolves.toEqual(GRANT);
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false, 0);
  });

  it('holds capture stopped for a revoke not yet recorded, across a relaunch', async () => {
    await store('u1', REVOKE);
    await restoreAnalyticsIntent('u1');
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
  });

  it('still applies a stored revoke when the bind cannot be written', async () => {
    await store('u1', REVOKE);
    await store(UNBOUND, GRANT);
    setItem.mockRejectedValueOnce(new Error('full'));
    await restoreAnalyticsIntent('u1');
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
  });

  it('applies what a second read finds when the first read fails', async () => {
    await store('u1', REVOKE);
    getItem.mockRejectedValueOnce(new Error('disk'));
    await restoreAnalyticsIntent('u1');
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
  });

  it('keeps capture stopped when storage cannot be read, since it may hold a revoke', async () => {
    getItem.mockRejectedValue(new Error('disk'));
    await restoreAnalyticsIntent('u1');
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
    expect(setItem).not.toHaveBeenCalled();
  });
});

// GOO-1102: a grant of a retired text is refused for good; kept, it would be resent forever and read
// as On. It is dropped, and an own revoke it waited behind becomes the answer.
describe('a grant of an earlier analytics text', () => {
  const OLD: AnalyticsIntent = { ...GRANT, version: '2026-10-08' };

  it('is dropped on restore, bound or not, and stops nothing', async () => {
    await store('u1', OLD);
    await store(UNBOUND, OLD);
    await restoreAnalyticsIntent('u1');
    await expect(intentOf('u1')).resolves.toBeNull();
    await expect(intentOf(UNBOUND)).resolves.toBeNull();
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false, 0);
  });

  it('leaves its own unrecorded revokes as the answer, still stopping capture', async () => {
    await store('u1', { ...OLD, afterRevokes: [10, 20] });
    await restoreAnalyticsIntent('u1');
    await expect(intentOf('u1')).resolves.toEqual({ kind: 'revoke', at: 20, afterRevokes: [10] });
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
  });

  // GOO-1102 review: binding first lost the new Allow, dropped as the account's "newer answer".
  it('binds an unbound grant of this text over the account\'s outdated one', async () => {
    await store('u1', OLD);
    await store(UNBOUND, GRANT);
    await restoreAnalyticsIntent('u1');
    await expect(intentOf('u1')).resolves.toEqual(GRANT);
    await expect(intentOf(UNBOUND)).resolves.toBeNull();
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', false, 0);
  });

  it('keeps the own revokes an outdated grant waited behind, over an unbound grant', async () => {
    await store('u1', { ...OLD, afterRevokes: [10, 20] });
    await store(UNBOUND, GRANT);
    await restoreAnalyticsIntent('u1');
    await expect(intentOf('u1')).resolves.toEqual({ kind: 'revoke', at: 20, afterRevokes: [10] });
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
  });

  it('counts as dropped when the restore cannot write it', async () => {
    await store('u1', { ...OLD, afterRevokes: [10] });
    setItem.mockRejectedValueOnce(new Error('full'));
    await restoreAnalyticsIntent('u1');
    expect(setAnalyticsRevokePending).toHaveBeenCalledWith('u1', true, 0);
  });

  it('is never sent: the send drops it and sends what it waited behind', async () => {
    await store('u1', OLD);
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).not.toHaveBeenCalled();
    await expect(intentOf('u1')).resolves.toBeNull();

    await store('u1', { ...OLD, afterRevokes: [10] });
    mockRevoke.mockResolvedValue(answer());
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).not.toHaveBeenCalled();
    expect(mockRevoke).toHaveBeenCalledWith('u1', 'analytics-revoke:10');
    await expect(intentOf('u1')).resolves.toBeNull();
  });

  it('is kept unsent, and reported, when the drop cannot be stored', async () => {
    await store('u1', OLD);
    setItem.mockRejectedValueOnce(new Error('full'));
    await sendAnalyticsIntent('u1', hooks);
    expect(mockGrant).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'analyticsConsent', step: 'clear' } });
  });
});
