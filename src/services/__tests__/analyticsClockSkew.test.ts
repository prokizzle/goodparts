/**
 * GOO-969: the device clock and the server clock disagree. grant_consent orders a grant against the
 * account holder's revokes by comparing the grant's device time with the revoke's server time, so
 * the app must order its grants by what it knew, not by its own clock:
 * - slow device: a re-enable after this device's own revoke is stamped later than that revoke, so
 *   the server never refuses it as superseded;
 * - fast device: a grant made before a revoke this device had not seen is dropped when the ledger
 *   shows that revoke, however late the device's clock stamped the grant.
 * Real gate, real intent store, real outbox and actions; the ledger RPCs are mocked.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  analyticsConsentState,
  applyLedgerAnalyticsConsent,
  resetAnalyticsConsentForTests,
  setAnalyticsConsentAccount,
} from '../analyticsConsent';
import { grantAnalyticsConsent, pendingAnalyticsIntent, revokeAnalyticsConsent } from '../analyticsConsentActions';
import { sendAnalyticsIntent } from '../analyticsLedgerOutbox';
import { resetAnalyticsIntentStoreForTests } from '../analyticsIntentStore';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';
import { syncConsentLedger } from '../consentLedger';
import { grantConsentRpc, revokeAnalyticsConsentRpc } from '../../supabase/journal';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../consentLedger', () => ({ syncConsentLedger: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  grantConsentRpc: jest.fn(),
  revokeAnalyticsConsentRpc: jest.fn(),
  ledgerFailureOf: (e: unknown) => (e as { ledgerFailure?: string } | null)?.ledgerFailure ?? 'transient',
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const mockSync = syncConsentLedger as jest.Mock;
const mockGrant = grantConsentRpc as jest.Mock;
const mockRevoke = revokeAnalyticsConsentRpc as jest.Mock;
const hooks = { onMissing: jest.fn(), report: jest.fn() };

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 3,
  kind: 'analytics' as const,
  app: 'goodparts',
  version: ANALYTICS_CONSENT_VERSION,
  grantedAt: '2026-10-08T07:00:00Z',
  revokedAt: null as string | null,
  carried: false,
  ...overrides,
});

/** The device clock. */
const DEVICE_NOW = Date.parse('2026-10-08T08:00:00.000Z');

let disk: string | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  resetAnalyticsConsentForTests();
  resetAnalyticsIntentStoreForTests();
  disk = null;
  getItem.mockImplementation(async () => disk);
  setItem.mockImplementation(async (_key: string, value: string) => {
    disk = value;
  });
  // The sync flushes the outbox; the ledger read is driven by each test.
  mockSync.mockImplementation(async (uid: string | null) => {
    if (uid) await sendAnalyticsIntent(uid, hooks);
  });
  setAnalyticsConsentAccount('u1');
  applyLedgerAnalyticsConsent('u1', { rows: [row()], processingWithdrawn: false });
});

describe('a slow device clock', () => {
  it('stamps a re-enable later than the revoke the server just recorded, so it is not refused', async () => {
    // The server's clock runs 5 s ahead of the device's (with microseconds, as Postgres sends it).
    const serverRevokeAt = '2026-10-08T08:00:05.123456+00:00';
    mockRevoke.mockResolvedValue({ at: serverRevokeAt, previousAt: null, stampedIds: [3] });
    await revokeAnalyticsConsent('u1', DEVICE_NOW);
    expect(analyticsConsentState()).toBe('withdrawn');

    // One second later on the device: still 4 s before the server's revoke instant.
    mockGrant.mockResolvedValue(row({ id: 4, grantedAt: '2026-10-08T08:00:05.124Z' }));
    await grantAnalyticsConsent('u1', 'app_settings', DEVICE_NOW + 1000);

    const sent = mockGrant.mock.calls[0][0] as { grantedAt: string; clientKey: string };
    expect(Date.parse(sent.grantedAt)).toBeGreaterThan(Date.parse('2026-10-08T08:00:05.123Z'));
    expect(sent.clientKey).toBe(`analytics:${ANALYTICS_CONSENT_VERSION}:${Date.parse(sent.grantedAt)}`);
    expect(analyticsConsentState()).toBe('granted');
  });

  it('keeps the device time when it is already later than every revoke it knows of', async () => {
    applyLedgerAnalyticsConsent('u1', {
      rows: [row({ revokedAt: '2026-10-08T07:30:00Z' })],
      processingWithdrawn: false,
    });
    mockSync.mockImplementation(async () => {});
    await grantAnalyticsConsent('u1', 'app_settings', DEVICE_NOW);
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ at: DEVICE_NOW, seenRevokes: [3] });
  });
});

describe('a fast device clock', () => {
  it('drops a grant made before a revoke it had not seen, however late its clock stamped it', async () => {
    // Device A, clock an hour ahead, grants offline while its last ledger read shows row 3 live.
    mockSync.mockImplementation(async () => {});
    await grantAnalyticsConsent('u1', 'app_settings', DEVICE_NOW + 3_600_000);

    // Meanwhile the person turned analytics off on device B. A's next ledger read shows it, with a
    // server time earlier than A's stamp, so the server's time check alone would let it through.
    applyLedgerAnalyticsConsent('u1', {
      rows: [row({ revokedAt: '2026-10-08T08:00:30Z' })],
      processingWithdrawn: false,
    });
    await sendAnalyticsIntent('u1', hooks);

    expect(mockGrant).not.toHaveBeenCalled();
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('withdrawn');
    // An expected outcome of the person's own two answers, not a release bug.
    expect(hooks.report).not.toHaveBeenCalled();
  });

  it('still sends a grant made after every revoke it had seen', async () => {
    applyLedgerAnalyticsConsent('u1', {
      rows: [row({ revokedAt: '2026-10-08T07:30:00Z' })],
      processingWithdrawn: false,
    });
    mockSync.mockImplementation(async () => {});
    await grantAnalyticsConsent('u1', 'app_settings', DEVICE_NOW + 3_600_000);
    mockGrant.mockResolvedValue(row({ id: 4, grantedAt: '2026-10-08T09:00:00Z' }));

    await sendAnalyticsIntent('u1', hooks);

    expect(mockGrant).toHaveBeenCalledTimes(1);
    expect(analyticsConsentState()).toBe('granted');
  });
});
