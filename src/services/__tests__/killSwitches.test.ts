/**
 * The kill switches the gates read (GOO-1019): the fail-safe defaults, what each server read
 * does, the copy kept on the device, and the listeners.
 */
import * as Sentry from '@sentry/react-native';

const mockStorage = new Map<string, string>();
const mockStorageFail = { get: null as Error | null, set: null as Error | null };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn(async (key: string) => {
      if (mockStorageFail.get) throw mockStorageFail.get;
      return mockStorage.get(key) ?? null;
    }),
    setItem: jest.fn(async (key: string, value: string) => {
      if (mockStorageFail.set) throw mockStorageFail.set;
      mockStorage.set(key, value);
    }),
  },
}));

import {
  FAIL_SAFE_KILL_SWITCHES,
  KILL_SWITCH_CACHE_KEY,
  applyKillSwitchRead,
  beginKillSwitchRead,
  currentKillSwitches,
  hydrateKillSwitches,
  isFeatureOn,
  parseStoredKillSwitches,
  recordCloudVoicePaused,
  resetKillSwitchesForTests,
  subscribeKillSwitches,
  switchesAfterRead,
} from '../killSwitches';

const captureException = Sentry.captureException as jest.Mock;
const addBreadcrumb = Sentry.addBreadcrumb as jest.Mock;

const ALL_ON = { paywall: true, recording: true, cloud_voice: true, vault_reads: false, vault_writes: false, collection_grant_gate: false };

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function stored(): unknown {
  const raw = mockStorage.get(KILL_SWITCH_CACHE_KEY);
  return raw === undefined ? undefined : JSON.parse(raw);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.clear();
  mockStorageFail.get = null;
  mockStorageFail.set = null;
  resetKillSwitchesForTests();
});

describe('before anything is read', () => {
  it('keeps paywall and recording on and cloud voice off', () => {
    expect(currentKillSwitches()).toEqual({ paywall: true, recording: true, cloud_voice: false, vault_reads: false, vault_writes: false, collection_grant_gate: false });
    expect(isFeatureOn('paywall')).toBe(true);
    expect(isFeatureOn('recording')).toBe(true);
    expect(isFeatureOn('cloud_voice')).toBe(false);
  });

  it('cannot be changed by a caller holding the defaults', () => {
    expect(Object.isFrozen(FAIL_SAFE_KILL_SWITCHES)).toBe(true);
  });
});

describe('a server read', () => {
  it('adopts what the server says, and keeps it on the device', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { paywall: false, recording: true, cloud_voice: true } });
    await flush();

    expect(currentKillSwitches()).toEqual({ paywall: false, recording: true, cloud_voice: true, vault_reads: false, vault_writes: false, collection_grant_gate: false });
    expect(stored()).toEqual({ paywall: false, recording: true, cloud_voice: true, vault_reads: false, vault_writes: false, collection_grant_gate: false });
  });

  it('reads a key the answer leaves out as on, as the server does', () => {
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });

    expect(currentKillSwitches()).toEqual({ paywall: true, recording: false, cloud_voice: true, vault_reads: false, vault_writes: false, collection_grant_gate: false });
  });

  it('reads an old server, which has no switches, as all on', () => {
    applyKillSwitchRead({ kind: 'unavailable' });

    expect(currentKillSwitches()).toEqual(ALL_ON);
  });

  it('keeps the last switches when a read fails', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: false } });
    await flush();
    const setItem = jest.requireMock('@react-native-async-storage/async-storage').default.setItem as jest.Mock;
    setItem.mockClear();

    applyKillSwitchRead({ kind: 'failed' });

    expect(currentKillSwitches()).toEqual({ paywall: true, recording: true, cloud_voice: false, vault_reads: false, vault_writes: false, collection_grant_gate: false });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('keeps the fail-safe defaults when the first read fails', () => {
    applyKillSwitchRead({ kind: 'failed' });

    expect(currentKillSwitches()).toEqual(FAIL_SAFE_KILL_SWITCHES);
  });

  it('does not write the device copy again for an unchanged read', async () => {
    applyKillSwitchRead({ kind: 'read', rows: {} });
    await flush();
    const setItem = jest.requireMock('@react-native-async-storage/async-storage').default.setItem as jest.Mock;
    setItem.mockClear();

    applyKillSwitchRead({ kind: 'read', rows: { paywall: true } });
    await flush();

    expect(setItem).not.toHaveBeenCalled();
  });

  it('leaves a breadcrumb, and keeps the switches, when the device copy cannot be written', async () => {
    mockStorageFail.set = new Error('disk full');

    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await flush();

    expect(isFeatureOn('recording')).toBe(false);
    expect(addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'kill-switches', message: 'stored kill switches: save failed', data: { error: 'disk full' } }),
    );
  });

  it('notes a non-Error storage failure by its text', async () => {
    mockStorageFail.set = 'quota' as unknown as Error;

    applyKillSwitchRead({ kind: 'read', rows: {} });
    await flush();

    expect(addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { error: 'quota' } }));
  });

  it('writes the device copy in the order the switches changed, however slow each write is', async () => {
    // A paused answer, then an "on" read: the "on" write must not land first and be overwritten.
    const setItem = jest.requireMock('@react-native-async-storage/async-storage').default.setItem as jest.Mock;
    const pending: (() => void)[] = [];
    const slowWrite = (key: string, value: string) =>
      new Promise<void>((resolve) => {
        pending.push(() => {
          mockStorage.set(key, value);
          resolve();
        });
      });
    setItem.mockImplementationOnce(slowWrite).mockImplementationOnce(slowWrite).mockImplementationOnce(slowWrite);
    applyKillSwitchRead({ kind: 'read', rows: {} });
    await flush();
    pending.shift()!();
    await flush();

    recordCloudVoicePaused();
    applyKillSwitchRead({ kind: 'read', rows: {} });
    await flush();

    expect(setItem).toHaveBeenCalledTimes(2); // the "on" write waits for the paused one
    pending.shift()!();
    await flush();
    expect(setItem).toHaveBeenCalledTimes(3);
    pending.shift()!();
    await flush();

    expect(stored()).toEqual(ALL_ON);
  });

  it('still writes the newer copy after an earlier write failed', async () => {
    mockStorageFail.set = new Error('disk full');
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await flush();
    mockStorageFail.set = null;

    applyKillSwitchRead({ kind: 'read', rows: {} });
    await flush();

    expect(stored()).toEqual(ALL_ON);
  });
});

describe('beginKillSwitchRead', () => {
  it('applies a read that is still the newest', () => {
    const apply = beginKillSwitchRead();

    apply({ kind: 'read', rows: { paywall: false } });

    expect(isFeatureOn('paywall')).toBe(false);
  });

  it('drops an older read that answers after a newer one began, from any caller', () => {
    const older = beginKillSwitchRead();
    const newer = beginKillSwitchRead();

    newer({ kind: 'read', rows: {} });
    older({ kind: 'read', rows: { recording: false } });

    expect(currentKillSwitches()).toEqual(ALL_ON);
  });
});

describe('switchesAfterRead', () => {
  it('changes nothing for a failed read', () => {
    expect(switchesAfterRead({ kind: 'failed' })).toBeNull();
  });
});

describe('the copy on the device', () => {
  it('is adopted at launch, before any read', async () => {
    mockStorage.set(KILL_SWITCH_CACHE_KEY, JSON.stringify({ paywall: true, recording: false, cloud_voice: true }));

    await hydrateKillSwitches();

    expect(currentKillSwitches()).toEqual({ paywall: true, recording: false, cloud_voice: true, vault_reads: false, vault_writes: false, collection_grant_gate: false });
  });

  it('is loaded once per process', async () => {
    const first = hydrateKillSwitches();
    expect(hydrateKillSwitches()).toBe(first);
    await first;
  });

  it('never replaces a server read that landed first', async () => {
    mockStorage.set(KILL_SWITCH_CACHE_KEY, JSON.stringify({ paywall: true, recording: true, cloud_voice: false }));

    const hydrating = hydrateKillSwitches();
    applyKillSwitchRead({ kind: 'read', rows: {} });
    await hydrating;

    expect(currentKillSwitches()).toEqual(ALL_ON);
  });

  it('keeps the fail-safe defaults when there is no copy', async () => {
    await hydrateKillSwitches();

    expect(currentKillSwitches()).toEqual(FAIL_SAFE_KILL_SWITCHES);
  });

  it('is ignored when this build cannot read it', async () => {
    mockStorage.set(KILL_SWITCH_CACHE_KEY, JSON.stringify({ paywall: true, recording: 'on', cloud_voice: true }));

    await hydrateKillSwitches();

    expect(currentKillSwitches()).toEqual(FAIL_SAFE_KILL_SWITCHES);
  });

  it('leaves a breadcrumb, and the defaults, when it cannot be read', async () => {
    mockStorageFail.get = new Error('locked');

    await hydrateKillSwitches();

    expect(currentKillSwitches()).toEqual(FAIL_SAFE_KILL_SWITCHES);
    expect(addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'stored kill switches: read failed', level: 'warning' }),
    );
  });
});

describe('parseStoredKillSwitches', () => {
  it('reads a well-formed copy, and only its three switches', () => {
    expect(parseStoredKillSwitches(JSON.stringify({ ...ALL_ON, extra: 1 }))).toEqual(ALL_ON);
  });

  it('refuses a missing, malformed or partial copy', () => {
    expect(parseStoredKillSwitches(null)).toBeNull();
    expect(parseStoredKillSwitches('{not json')).toBeNull();
    expect(parseStoredKillSwitches('null')).toBeNull();
    expect(parseStoredKillSwitches('[true, true, true]')).toBeNull();
    expect(parseStoredKillSwitches(JSON.stringify({ paywall: true, recording: true }))).toBeNull();
  });
});

describe('the server answering cloud_voice_paused', () => {
  it('records cloud voice as off, as if read, and keeps the rest', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { paywall: false } });
    await flush();

    recordCloudVoicePaused();
    await flush();

    expect(currentKillSwitches()).toEqual({ paywall: false, recording: true, cloud_voice: false, vault_reads: false, vault_writes: false, collection_grant_gate: false });
    expect(stored()).toEqual({ paywall: false, recording: true, cloud_voice: false, vault_reads: false, vault_writes: false, collection_grant_gate: false });
  });
});

describe('listeners', () => {
  it('hear each change with the new and previous switches, until they unsubscribe', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeKillSwitches(listener);

    applyKillSwitchRead({ kind: 'read', rows: {} });
    expect(listener).toHaveBeenCalledWith(ALL_ON, FAIL_SAFE_KILL_SWITCHES);

    unsubscribe();
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hear nothing when the effective switches stay the same', () => {
    const listener = jest.fn();
    subscribeKillSwitches(listener);

    // The fail-safe defaults, now read: nothing a gate sees has changed.
    applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: false } });

    expect(listener).not.toHaveBeenCalled();
  });

  it('hear the device copy adopted at launch', async () => {
    mockStorage.set(KILL_SWITCH_CACHE_KEY, JSON.stringify(ALL_ON));
    const listener = jest.fn();
    subscribeKillSwitches(listener);

    await hydrateKillSwitches();

    expect(listener).toHaveBeenCalledWith(ALL_ON, FAIL_SAFE_KILL_SWITCHES);
  });

  it('a listener that throws is reported, and the others still hear the change', () => {
    const bug = new Error('listener bug');
    const after = jest.fn();
    subscribeKillSwitches(() => {
      throw bug;
    });
    subscribeKillSwitches(after);

    applyKillSwitchRead({ kind: 'read', rows: {} });

    expect(captureException).toHaveBeenCalledWith(bug, { tags: { flow: 'killSwitchListener' } });
    expect(after).toHaveBeenCalled();
  });
});

describe('the vault switches (GOO-1034)', () => {
  it('are off before anything is read, and off when the server leaves them out', () => {
    expect(isFeatureOn('vault_reads')).toBe(false);
    expect(isFeatureOn('vault_writes')).toBe(false);
    applyKillSwitchRead({ kind: 'read', rows: { paywall: true } });
    expect(currentKillSwitches()).toMatchObject({ vault_reads: false, vault_writes: false });
  });

  it('are off on an old server with no switches at all', () => {
    applyKillSwitchRead({ kind: 'unavailable' });
    expect(currentKillSwitches()).toMatchObject({ vault_reads: false, vault_writes: false });
  });

  it('turn on only when the server says so, each on its own', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { vault_reads: true } });
    await flush();
    expect(currentKillSwitches()).toMatchObject({ vault_reads: true, vault_writes: false });
    expect(stored()).toMatchObject({ vault_reads: true, vault_writes: false });
    applyKillSwitchRead({ kind: 'read', rows: { vault_reads: true, vault_writes: true } });
    expect(isFeatureOn('vault_writes')).toBe(true);
  });

  it('read a copy an older build kept, which has no vault keys, as off', () => {
    expect(parseStoredKillSwitches(JSON.stringify({ paywall: true, recording: true, cloud_voice: true }))).toEqual(ALL_ON);
    expect(parseStoredKillSwitches(JSON.stringify({ ...ALL_ON, vault_reads: true }))).toMatchObject({ vault_reads: true });
    expect(parseStoredKillSwitches(JSON.stringify({ ...ALL_ON, vault_reads: 'yes' }))).toBeNull();
    expect(parseStoredKillSwitches(JSON.stringify({ paywall: true, recording: true }))).toBeNull();
  });
});

describe('the collection-grant gate (GOO-1020)', () => {
  it('is off before anything is read, when the server leaves it out, and on an old server', () => {
    expect(isFeatureOn('collection_grant_gate')).toBe(false);
    applyKillSwitchRead({ kind: 'read', rows: { paywall: true } });
    expect(isFeatureOn('collection_grant_gate')).toBe(false);
    applyKillSwitchRead({ kind: 'unavailable' });
    expect(isFeatureOn('collection_grant_gate')).toBe(false);
  });

  it('turns on only when the server says so, and is kept on the device', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { collection_grant_gate: true } });
    await flush();
    expect(isFeatureOn('collection_grant_gate')).toBe(true);
    expect(stored()).toMatchObject({ collection_grant_gate: true });
  });

  it('reads a copy an older build kept, which has no gate key, as off', () => {
    const olderCopy = { paywall: true, recording: true, cloud_voice: true, vault_reads: false, vault_writes: false };
    expect(parseStoredKillSwitches(JSON.stringify(olderCopy))).toEqual(ALL_ON);
  });
});
