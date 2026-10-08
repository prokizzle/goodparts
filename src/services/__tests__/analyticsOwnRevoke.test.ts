/**
 * GOO-969: a re-enable after this device's OWN revoke must survive, whatever the clocks and the
 * network did to that revoke. Two ways it used to fail closed and lose the opt-in:
 * - the revoke stamped no row, so the only record of it was the server's marker
 *   (profiles.analytics_revoked_at), which a slow device clock then stamped the grant before;
 * - the revoke was still in flight (or its answer was lost) when the grant replaced it, so the row
 *   it stamped read as a revoke made elsewhere that the grant had not seen.
 * A revoke made on another device still drops a grant made blind to it (analyticsClockSkew.test.ts).
 *
 * Real gate, real intent store, outbox and actions; the ledger is a simulated server that applies
 * grant_consent's rule: an analytics grant no later than the account's latest revoke (row or
 * marker) is refused as `analytics_grant_superseded`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  analyticsConsentState,
  applyLedgerAnalyticsConsent,
  resetAnalyticsConsentForTests,
  setAnalyticsConsentAccount,
} from '../analyticsConsent';
import { grantAnalyticsConsent, pendingAnalyticsIntent, revokeAnalyticsConsent } from '../analyticsConsentActions';
import { restoreAnalyticsIntent, sendAnalyticsIntent } from '../analyticsLedgerOutbox';
import { resetAnalyticsIntentStoreForTests } from '../analyticsIntentStore';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';
import type { LedgerConsent } from '../consentLedgerState';
import type { AnalyticsRevokeReceipt } from '../../supabase/journalConsents';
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
const superseded = () => Object.assign(new Error('analytics_grant_superseded'), { ledgerFailure: 'superseded' });

const DEVICE_START = Date.parse('2026-10-08T08:00:00.000Z');
/** Postgres sends microseconds; the server's instants carry 456 µs past the millisecond. */
const MICROS = 456;

const usOf = (ms: number) => ms * 1000 + MICROS;
const isoOf = (us: number) =>
  new Date(Math.floor(us / 1000)).toISOString().replace('Z', `${String(us % 1000).padStart(3, '0')}+00:00`);

interface Server {
  rows: LedgerConsent[];
  /** profiles.analytics_revoked_at, in µs. */
  markerUs: number | null;
  /** profiles.analytics_revoke_receipt: the latest off's client key and answer. */
  receipt: { key: string | null; answer: AnalyticsRevokeReceipt } | null;
  nextId: number;
  online: boolean;
  /** The server clock runs this far ahead of the device's. */
  skewMs: number;
}

let disk: string | null = null;
let deviceNow = DEVICE_START;
let server: Server;
let chain: Promise<unknown> = Promise.resolve();

const serverUs = () => usOf(deviceNow + server.skewMs);

const row = (overrides: Partial<LedgerConsent> = {}): LedgerConsent => ({
  id: 5,
  kind: 'analytics',
  app: 'goodparts',
  version: ANALYTICS_CONSENT_VERSION,
  grantedAt: '2026-10-08T07:00:00Z',
  revokedAt: null,
  carried: false,
  ...overrides,
});

/**
 * revoke_analytics_consent: stamps every live analytics row, writes the marker, and answers with
 * what it did; a resend under the latest off's client key replays that answer. Another device's
 * off is a call with no key of this device's.
 */
function serverRevoke(key: string | null = null): AnalyticsRevokeReceipt {
  if (key !== null && server.receipt?.key === key) return server.receipt.answer;
  const at = serverUs();
  const stampedIds = server.rows.filter((r) => r.kind === 'analytics' && r.revokedAt === null).map((r) => r.id);
  server.rows = server.rows.map((r) => (stampedIds.includes(r.id) ? { ...r, revokedAt: isoOf(at) } : r));
  const answer = { at: isoOf(at), previousAt: server.markerUs === null ? null : isoOf(server.markerUs), stampedIds };
  server.markerUs = at;
  server.receipt = { key, answer };
  return answer;
}

/** grant_consent('analytics'): refused when the account's latest revoke is no earlier than the grant. */
function serverGrant(grantedAt: string): LedgerConsent {
  const grantUs = Date.parse(grantedAt) * 1000;
  const rowRevokes = server.rows.flatMap((r) => (r.revokedAt === null ? [] : [Date.parse(r.revokedAt) * 1000 + MICROS]));
  const latest = Math.max(server.markerUs ?? -Infinity, ...rowRevokes);
  if (latest >= grantUs) throw superseded();
  const receipt = row({ id: server.nextId++, grantedAt });
  server.rows = [...server.rows, receipt];
  return receipt;
}

/** consentLedger.syncConsentLedger, serial: restore (read the ledger), then flush the outbox. */
function sync(uid: string | null): Promise<void> {
  if (!uid) return Promise.resolve();
  const run = chain.then(async () => {
    await restoreAnalyticsIntent(uid);
    applyLedgerAnalyticsConsent(uid, server.online ? { rows: server.rows, processingWithdrawn: false } : null);
    if (server.online) await sendAnalyticsIntent(uid, hooks);
  });
  chain = run.catch(() => undefined);
  return run;
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  resetAnalyticsConsentForTests();
  resetAnalyticsIntentStoreForTests();
  disk = null;
  deviceNow = DEVICE_START;
  chain = Promise.resolve();
  server = { rows: [], markerUs: null, receipt: null, nextId: 6, online: true, skewMs: 0 };
  getItem.mockImplementation(async () => disk);
  setItem.mockImplementation(async (_key: string, value: string) => {
    disk = value;
  });
  mockSync.mockImplementation(sync);
  mockGrant.mockImplementation(async (args: { grantedAt: string }) => {
    if (!server.online) throw new Error('Network request failed');
    return serverGrant(args.grantedAt);
  });
  mockRevoke.mockImplementation(async (_uid: string, key: string) => {
    if (!server.online) throw new Error('Network request failed');
    return serverRevoke(key);
  });
  setAnalyticsConsentAccount('u1');
});

describe('a slow device clock and a revoke that stamped no row', () => {
  it('stamps the re-enable after the server marker that revoke wrote, so it is accepted', async () => {
    server.skewMs = 120_000; // the device runs two minutes slow
    applyLedgerAnalyticsConsent('u1', { rows: [], processingWithdrawn: false });

    // Offline: on, then off. The revoke replaces the unsent grant, so no row will ever exist.
    server.online = false;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    deviceNow += 5_000;
    await revokeAnalyticsConsent('u1', deviceNow);
    expect(mockGrant).not.toHaveBeenCalled();

    // Back online: the revoke lands, stamps nothing, and writes the marker at server time T.
    server.online = true;
    await sync('u1');
    expect(mockRevoke).toHaveBeenCalledTimes(1);
    expect(server.markerUs).not.toBeNull();
    const markerUs = server.markerUs as number;
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();

    // 30 s later the person turns it back on: the device clock reads T - 90 s.
    deviceNow += 30_000;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);

    const sent = mockGrant.mock.calls.at(-1)?.[0] as { grantedAt: string };
    expect(Date.parse(sent.grantedAt) * 1000).toBeGreaterThan(markerUs);
    expect(hooks.report).not.toHaveBeenCalled();
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('granted');
  });

  it('remembers the marker across a relaunch', async () => {
    server.skewMs = 120_000;
    applyLedgerAnalyticsConsent('u1', { rows: [], processingWithdrawn: false });
    await revokeAnalyticsConsent('u1', deviceNow);
    const markerUs = server.markerUs as number;

    // A cold start: the in-memory gate knows nothing; only storage survives.
    resetAnalyticsConsentForTests();
    resetAnalyticsIntentStoreForTests();
    chain = Promise.resolve();
    setAnalyticsConsentAccount('u1');
    await sync('u1');

    deviceNow += 30_000;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    const sent = mockGrant.mock.calls.at(-1)?.[0] as { grantedAt: string };
    expect(Date.parse(sent.grantedAt) * 1000).toBeGreaterThan(markerUs);
    expect(analyticsConsentState()).toBe('granted');
  });
});

describe("a grant that replaces this device's own unrecorded revoke", () => {
  beforeEach(() => {
    server.rows = [row({ id: 5 })];
    applyLedgerAnalyticsConsent('u1', { rows: server.rows, processingWithdrawn: false });
  });

  it('survives the revoke landing after the screen gave up waiting on it', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    let land: () => void = () => undefined;
    mockRevoke.mockImplementationOnce(
      (_uid: string, key: string) =>
        new Promise((resolve) => {
          land = () => resolve(serverRevoke(key));
        }),
    );

    // Off, on a slow network: the screen moves on at 8 s with the RPC still in flight.
    const revoking = revokeAnalyticsConsent('u1', deviceNow);
    await jest.advanceTimersByTimeAsync(8_000);
    await expect(revoking).resolves.toBe(true);
    expect(mockRevoke).toHaveBeenCalledTimes(1);

    // On again, before the revoke lands: the last ledger answer still shows row 5 live.
    deviceNow += 10_000;
    const granting = grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    await flushMicrotasks();
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ kind: 'grant' });

    // The revoke lands at the server after the grant was given, and stamps row 5.
    deviceNow += 5_000;
    land();
    await jest.advanceTimersByTimeAsync(8_000);
    await granting;
    await chain;

    expect(server.rows.find((r) => r.id === 5)?.revokedAt).not.toBeNull();
    expect(mockGrant).toHaveBeenCalledTimes(1);
    expect(hooks.report).not.toHaveBeenCalled();
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('granted');
  });

  it('survives a revoke the server recorded but whose answer was lost', async () => {
    mockRevoke.mockImplementationOnce(async (_uid: string, key: string) => {
      serverRevoke(key);
      throw new Error('Network request failed');
    });

    await revokeAnalyticsConsent('u1', deviceNow);
    // Kept for the next sync: the device never heard the server record it.
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ kind: 'revoke' });

    deviceNow += 10_000;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);

    expect(mockGrant).toHaveBeenCalledTimes(1);
    expect(hooks.report).not.toHaveBeenCalled();
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('granted');
  });

  it('sends a replaced revoke that never reached the server, so a later off elsewhere still wins', async () => {
    mockRevoke.mockImplementationOnce(async () => {
      throw new Error('Network request failed');
    });
    await revokeAnalyticsConsent('u1', deviceNow);
    await expect(pendingAnalyticsIntent('u1')).resolves.toMatchObject({ kind: 'revoke' });

    // Offline, on again with a clock an hour fast: the grant replaces the unsent revoke.
    server.online = false;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow + 3_600_000);

    // Another device then turns analytics off, stamping row 5.
    deviceNow += 10_000;
    serverRevoke();
    server.online = true;
    await sync('u1');

    expect(mockGrant).not.toHaveBeenCalled();
    expect(server.rows.filter((r) => r.revokedAt === null)).toEqual([]);
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('withdrawn');
  });

  it("does not credit the grant with a revoke another device made while this device's was in flight", async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    let land: () => void = () => undefined;
    mockRevoke.mockImplementationOnce(
      (_uid: string, key: string) =>
        new Promise((resolve) => {
          land = () => resolve(serverRevoke(key));
        }),
    );
    const revoking = revokeAnalyticsConsent('u1', deviceNow);
    await jest.advanceTimersByTimeAsync(8_000);
    await revoking;

    deviceNow += 2_000; // +10 s: on again, queued behind the revoke in flight
    const granting = grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    await flushMicrotasks();

    deviceNow += 2_000; // +12 s: another device turns analytics off, stamping row 5
    serverRevoke();

    deviceNow += 3_000; // +15 s: this device's revoke lands; nothing is left to stamp
    land();
    await jest.advanceTimersByTimeAsync(8_000);
    await granting;
    await chain;

    expect(server.rows.filter((r) => r.revokedAt === null)).toEqual([]);
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).not.toBe('granted');
  });

  it('survives off, on, off, on when the first off was recorded but its answer lost', async () => {
    mockRevoke.mockImplementationOnce(async (_uid: string, key: string) => {
      serverRevoke(key);
      throw new Error('Network request failed');
    });
    await revokeAnalyticsConsent('u1', deviceNow);

    // Offline: on, then off again. Nothing reaches the server.
    server.online = false;
    deviceNow += 10_000;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    deviceNow += 10_000;
    await revokeAnalyticsConsent('u1', deviceNow);

    // Online again, and on: the second off is the first one resent, and the grant follows it.
    server.online = true;
    deviceNow += 10_000;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);

    expect(mockGrant).toHaveBeenCalledTimes(1);
    expect(hooks.report).not.toHaveBeenCalled();
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('granted');
  });

  /** Another device turns analytics on: its grant lands now, after every off so far. */
  function foreignGrant(): LedgerConsent {
    return serverGrant(new Date(deviceNow + server.skewMs + 1).toISOString());
  }

  it('stamps a grant made elsewhere between two offs, though the first off was recorded but its answer lost', async () => {
    mockRevoke.mockImplementationOnce(async (_uid: string, key: string) => {
      serverRevoke(key);
      throw new Error('Network request failed');
    });
    await revokeAnalyticsConsent('u1', deviceNow);

    // Offline: on again.
    server.online = false;
    deviceNow += 10_000;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow);

    // Another device turns analytics on after that first off; then this device turns it off.
    deviceNow += 10_000;
    const foreign = foreignGrant();
    deviceNow += 10_000;
    await revokeAnalyticsConsent('u1', deviceNow);

    server.online = true;
    await sync('u1');

    expect(server.rows.find((r) => r.id === foreign.id)?.revokedAt).not.toBeNull();
    expect(server.rows.filter((r) => r.revokedAt === null)).toEqual([]);
    expect(server.markerUs as number).toBeGreaterThan(Date.parse(foreign.grantedAt) * 1000);
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).not.toBe('granted');
  });

  it('stamps a grant made elsewhere between two offs when the first off answers late', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    let answer: () => void = () => undefined;
    // The first off lands at once; its answer is slow on the way back.
    mockRevoke.mockImplementationOnce((_uid: string, key: string) => {
      const receipt = serverRevoke(key);
      return new Promise((resolve) => {
        answer = () => resolve(receipt);
      });
    });
    const revoking = revokeAnalyticsConsent('u1', deviceNow);
    await jest.advanceTimersByTimeAsync(8_000);
    await revoking;

    // On again, queued behind it; another device turns analytics on; this device turns it off.
    deviceNow += 2_000;
    const granting = grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    await flushMicrotasks();
    deviceNow += 2_000;
    const foreign = foreignGrant();
    deviceNow += 2_000;
    const revokingAgain = revokeAnalyticsConsent('u1', deviceNow);
    await flushMicrotasks();

    // The first off's answer arrives; the second off goes out after it.
    answer();
    await jest.advanceTimersByTimeAsync(16_000);
    await Promise.all([granting, revokingAgain]);
    await chain;
    await sync('u1');

    expect(server.rows.find((r) => r.id === foreign.id)?.revokedAt).not.toBeNull();
    expect(server.rows.filter((r) => r.revokedAt === null)).toEqual([]);
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).not.toBe('granted');
  });

  it('keeps a newer off when storage cannot be read as the first off is recorded', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    let answer: () => void = () => undefined;
    mockRevoke.mockImplementationOnce((_uid: string, key: string) => {
      const receipt = serverRevoke(key);
      return new Promise((resolve) => {
        answer = () => resolve(receipt);
      });
    });
    const revoking = revokeAnalyticsConsent('u1', deviceNow);
    await jest.advanceTimersByTimeAsync(8_000);
    await revoking;

    deviceNow += 2_000;
    const granting = grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    await flushMicrotasks();
    deviceNow += 2_000;
    const foreign = foreignGrant();
    deviceNow += 2_000;
    const revokingAgain = revokeAnalyticsConsent('u1', deviceNow);
    await flushMicrotasks();

    // The first off's answer arrives just as storage fails one read.
    getItem.mockRejectedValueOnce(new Error('disk'));
    answer();
    await jest.advanceTimersByTimeAsync(16_000);
    await Promise.all([granting, revokingAgain]);
    await chain;
    await sync('u1');

    expect(server.rows.find((r) => r.id === foreign.id)?.revokedAt).not.toBeNull();
    expect(server.rows.filter((r) => r.revokedAt === null)).toEqual([]);
    expect(analyticsConsentState()).not.toBe('granted');
  });

  it('still drops a grant made blind to a revoke from another device', async () => {
    server.online = false;
    await grantAnalyticsConsent('u1', 'app_settings', deviceNow + 3_600_000);

    // Another device turns analytics off; this one never saw it.
    serverRevoke();
    server.online = true;
    await sync('u1');

    expect(mockGrant).not.toHaveBeenCalled();
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).toBe('withdrawn');
  });
});

describe('an own revoke in flight when nothing is live on the server', () => {
  beforeEach(() => {
    applyLedgerAnalyticsConsent('u1', { rows: [], processingWithdrawn: false });
  });

  async function offInFlightThenOn(foreignOffMeanwhile: boolean): Promise<void> {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    let land: () => void = () => undefined;
    mockRevoke.mockImplementationOnce(
      (_uid: string, key: string) =>
        new Promise((resolve) => {
          land = () => resolve(serverRevoke(key));
        }),
    );
    const revoking = revokeAnalyticsConsent('u1', deviceNow);
    await jest.advanceTimersByTimeAsync(8_000);
    await revoking;

    deviceNow += 2_000;
    const granting = grantAnalyticsConsent('u1', 'app_settings', deviceNow);
    await flushMicrotasks();

    deviceNow += 2_000;
    if (foreignOffMeanwhile) serverRevoke(); // another device: stamps nothing, moves the marker

    deviceNow += 3_000;
    land();
    await jest.advanceTimersByTimeAsync(8_000);
    await granting;
    await chain;
  }

  it('orders the grant after its own revoke, so it is accepted', async () => {
    await offInFlightThenOn(false);
    expect(server.rows.filter((r) => r.revokedAt === null)).toHaveLength(1);
    expect(analyticsConsentState()).toBe('granted');
  });

  it('does not move the grant past an off made elsewhere before its own revoke landed', async () => {
    await offInFlightThenOn(true);
    expect(server.rows.filter((r) => r.revokedAt === null)).toEqual([]);
    await expect(pendingAnalyticsIntent('u1')).resolves.toBeNull();
    expect(analyticsConsentState()).not.toBe('granted');
  });
});
