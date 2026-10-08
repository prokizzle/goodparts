/**
 * GOO-969: a toggle-off that lands while a restore's bind is waiting on storage. The restore read
 * no revoke, but the person turned analytics off after that read began: capture must stay off.
 * Real gate, real intent store and outbox; storage is held open by a controlled promise.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  analyticsConsentState,
  applyLedgerAnalyticsConsent,
  resetAnalyticsConsentForTests,
  setAnalyticsConsentAccount,
} from '../analyticsConsent';
import { grantAnalyticsConsent, revokeAnalyticsConsent } from '../analyticsConsentActions';
import { restoreAnalyticsIntent } from '../analyticsLedgerOutbox';
import { resetAnalyticsIntentStoreForTests, updateAnalyticsIntents } from '../analyticsIntentStore';
import { withAnalyticsIntent } from '../analyticsIntentState';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../consentLedger', () => ({ syncConsentLedger: jest.fn(async () => {}) }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

const LIVE_ROW = {
  id: 3,
  kind: 'analytics' as const,
  app: 'goodparts',
  version: ANALYTICS_CONSENT_VERSION,
  grantedAt: '2025-10-08T05:06:40Z',
  revokedAt: null,
  carried: false,
};

let disk: string | null = null;

function deferred(): { readonly promise: Promise<void>; readonly release: () => void } {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** The next storage read waits until the returned release is called. */
function holdNextRead(): () => void {
  const gate = deferred();
  getItem.mockImplementationOnce(async () => {
    await gate.promise;
    return disk;
  });
  return gate.release;
}

beforeEach(() => {
  jest.clearAllMocks();
  resetAnalyticsConsentForTests();
  resetAnalyticsIntentStoreForTests();
  disk = null;
  getItem.mockImplementation(async () => disk);
  setItem.mockImplementation(async (_key: string, value: string) => {
    disk = value;
  });
  setAnalyticsConsentAccount('u1');
  applyLedgerAnalyticsConsent('u1', { rows: [LIVE_ROW], processingWithdrawn: false });
});

describe('restoreAnalyticsIntent racing the analytics toggle', () => {
  it('never clears a revoke made after its storage read began', async () => {
    expect(analyticsConsentState()).toBe('granted');
    const release = holdNextRead();

    const restore = restoreAnalyticsIntent('u1');
    const revoke = revokeAnalyticsConsent('u1', 1759900000500);
    // The toggle stops capture at once.
    expect(analyticsConsentState()).toBe('declined');

    release();
    await restore;
    // The restore's snapshot held no revoke; it must not reopen the gate.
    expect(analyticsConsentState()).toBe('declined');
    await revoke;
    expect(analyticsConsentState()).toBe('declined');
  });

  it('never re-stops capture for a revoke the person took back after its read began', async () => {
    await updateAnalyticsIntents((s) => withAnalyticsIntent(s, 'u1', { kind: 'revoke', at: 1759900000500 }));
    await restoreAnalyticsIntent('u1');
    expect(analyticsConsentState()).toBe('declined');

    const release = holdNextRead();
    const restore = restoreAnalyticsIntent('u1');
    const grant = grantAnalyticsConsent('u1', 'app_settings', 1759900000900);
    // The grant's own write is queued behind the held read; its pending flag clears after it.
    release();
    await restore;
    await grant;
    expect(analyticsConsentState()).toBe('granted');
  });

  it('still applies its snapshot when nothing changed meanwhile', async () => {
    await updateAnalyticsIntents((s) => withAnalyticsIntent(s, 'u1', { kind: 'revoke', at: 1759900000500 }));
    const release = holdNextRead();
    const restore = restoreAnalyticsIntent('u1');
    release();
    await restore;
    expect(analyticsConsentState()).toBe('declined');
  });
});
