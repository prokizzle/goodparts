import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  cachedTranscriptionPreference,
  loadTranscriptionPreference,
  saveTranscriptionChoice,
  saveCloudConsent,
  saveCloudChoiceWithConsent,
  bindUnboundCloudConsent,
  forgetCloudConsent,
  hasCloudConsentForTake,
  onTranscriptionPreferenceLanded,
} from '../transcriptionPreference';
import {
  CLOUD_CONSENT_VERSION,
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  serializeTranscriptionPreference,
  type TranscriptionPreference,
} from '../transcriptionPreferenceState';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
// The collection grant also asks the withdrawal authority (GOO-918); none is in force here.
jest.mock('../../supabase/journal', () => ({ activeProcessingWithdrawals: jest.fn().mockResolvedValue([]) }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;

const KEY = 'goodparts:transcriptionPreference';

// Every grant below is saved from the settings surface, which the ledger records as its channel.
const current = (at: number) => ({ at, version: CLOUD_CONSENT_VERSION, channel: 'app_settings' as const });

function pref(overrides: Partial<TranscriptionPreference> = {}): TranscriptionPreference {
  return { ...DEFAULT_TRANSCRIPTION_PREFERENCE, ...overrides };
}

const stored = (value: TranscriptionPreference) => serializeTranscriptionPreference(value);

// The module keeps a synchronous in-memory cache. Reset it to the default before
// each test by loading from an empty store, then clear the mocks so assertions
// only see the calls the test itself makes.
beforeEach(async () => {
  jest.clearAllMocks();
  getItem.mockResolvedValue(null);
  setItem.mockResolvedValue(undefined);
  await loadTranscriptionPreference();
  jest.clearAllMocks();
  getItem.mockResolvedValue(null);
  setItem.mockResolvedValue(undefined);
});

describe('cachedTranscriptionPreference', () => {
  it('returns the default before anything is saved', () => {
    expect(cachedTranscriptionPreference()).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
  });
});

describe('loadTranscriptionPreference', () => {
  it('hydrates the cache from a valid stored object', async () => {
    const value = pref({ choice: 'cloud', cloudConsents: { u1: current(42) } });
    getItem.mockResolvedValueOnce(stored(value));
    await expect(loadTranscriptionPreference()).resolves.toEqual(value);
    expect(cachedTranscriptionPreference()).toEqual(value);
    expect(getItem).toHaveBeenCalledWith(KEY);
  });

  it('does not let a slow startup read undo a choice saved while it was pending', async () => {
    let finishRead: (raw: string) => void = () => {};
    getItem.mockImplementationOnce(() => new Promise<string>((r) => { finishRead = r; }));
    const loading = loadTranscriptionPreference();

    await saveTranscriptionChoice('onDevice');
    finishRead(stored(pref({ choice: 'cloud', cloudConsents: { u1: current(42) } })));

    await expect(loading).resolves.toEqual(pref({ choice: 'onDevice' }));
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'onDevice' }));
  });

  it('waits for a consent write already pending before hydrating', async () => {
    let releaseWrite: () => void = () => {};
    let written: string | null = null;
    getItem.mockImplementation(async () => written);
    setItem.mockImplementationOnce((_key: string, value: string) => new Promise<void>((resolve) => {
      releaseWrite = () => { written = value; resolve(); };
    }));
    const saving = saveCloudConsent('u1', 42, 'app_settings');
    await Promise.resolve();
    const loading = loadTranscriptionPreference();
    await Promise.resolve();
    releaseWrite();
    await saving;
    expect((await loading).cloudConsents).toEqual({ u1: current(42) });
    expect(cachedTranscriptionPreference().cloudConsents).toEqual({ u1: current(42) });
  });

  it('falls back to the default when storage is empty', async () => {
    getItem.mockResolvedValueOnce(null);
    expect(await loadTranscriptionPreference()).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
  });

  it('logs to Sentry and falls back to the default when the read throws', async () => {
    const err = new Error('storage boom');
    getItem.mockRejectedValueOnce(err);
    const loaded = await loadTranscriptionPreference();
    expect(loaded).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(captureException).toHaveBeenCalledWith(err, {
      tags: { flow: 'loadTranscriptionPreference' },
    });
  });

  it('logs to Sentry and falls back to the default on corrupt JSON', async () => {
    getItem.mockResolvedValueOnce('not json');
    const loaded = await loadTranscriptionPreference();
    expect(loaded).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(captureException).toHaveBeenCalledTimes(1);
  });
});

describe('saveTranscriptionChoice', () => {
  it('updates the cache and persists the serialized preference', async () => {
    await expect(saveTranscriptionChoice('onDevice')).resolves.toBe(true);
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'onDevice' }));
    expect(setItem).toHaveBeenCalledWith(KEY, stored(pref({ choice: 'onDevice' })));
  });

  it('logs to Sentry and resolves false (never rejects) when the write fails', async () => {
    const err = new Error('write boom');
    setItem.mockRejectedValueOnce(err);
    await expect(saveTranscriptionChoice('cloud')).resolves.toBe(false);
    // The cache is restored to what storage holds, so the runtime never acts on the failed value.
    expect(cachedTranscriptionPreference()).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(captureException).toHaveBeenCalledWith(err, {
      tags: { flow: 'saveTranscriptionPreference' },
    });
  });

  it('rolls a failed write back to the last persisted value, not the default', async () => {
    await saveTranscriptionChoice('onDevice');
    setItem.mockRejectedValueOnce(new Error('write boom'));
    await expect(saveTranscriptionChoice('cloud')).resolves.toBe(false);
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'onDevice' }));
  });

  it('keeps a newer queued write when an older one fails', async () => {
    setItem.mockRejectedValueOnce(new Error('write boom'));
    const [first, second] = await Promise.all([saveTranscriptionChoice('cloud'), saveCloudConsent('u1', 5, 'app_settings')]);
    expect([first, second]).toEqual([false, true]);
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'cloud', cloudConsents: { u1: current(5) } }));
  });

  // The engine choice stays device-wide (GOO-654 binds only consent to an account).
  it('does not touch any account\'s consent', async () => {
    await saveCloudConsent('u1', 5, 'app_settings');
    await saveTranscriptionChoice('onDevice');
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'onDevice', cloudConsents: { u1: current(5) } }));
  });
});

describe('saveCloudChoiceWithConsent', () => {
  it('writes the choice and that account\'s consent together in one write', async () => {
    await saveTranscriptionChoice('onDevice');
    setItem.mockClear();
    await expect(saveCloudChoiceWithConsent('u1', 11, 'app_settings')).resolves.toBe(true);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledWith(KEY, stored(pref({ choice: 'cloud', cloudConsents: { u1: current(11) } })));
  });

  it('leaves neither the choice nor the consent behind when the write fails', async () => {
    await saveTranscriptionChoice('onDevice');
    setItem.mockRejectedValueOnce(new Error('write boom'));
    await expect(saveCloudChoiceWithConsent('u1', 11, 'app_settings')).resolves.toBe(false);
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'onDevice' }));
  });
});

describe('write serialization', () => {
  it('keeps the chain alive (and stays void-safe) if a write op throws unexpectedly', async () => {
    // Force the op itself to reject: setItem fails AND the Sentry reporter throws in the catch.
    setItem.mockRejectedValueOnce(new Error('write fail'));
    captureException.mockImplementationOnce(() => {
      throw new Error('reporter blew up');
    });
    // The returned promise still resolves, reporting the failure (no unhandled rejection
    // under `void save…`)...
    await expect(saveTranscriptionChoice('cloud')).resolves.toBe(false);
    // ...and the chain is not wedged, so a later write still runs and lands.
    await expect(saveCloudConsent('u1', 7, 'app_settings')).resolves.toBe(true);
    // The failed choice was rolled back, so the consent write lands on the persisted default.
    expect(cachedTranscriptionPreference()).toEqual(pref({ cloudConsents: { u1: current(7) } }));
    expect(setItem).toHaveBeenLastCalledWith(KEY, stored(pref({ cloudConsents: { u1: current(7) } })));
  });

  it('persists concurrent choice+consent writes in order, ending with consent set', async () => {
    // The onboarding cloud path fires both writes un-awaited (`void save…`). They target
    // the same key; serialization must land them in submission order so the consent write
    // is last and storage doesn't end on a null-consent snapshot.
    await Promise.all([saveTranscriptionChoice('cloud'), saveCloudConsent('u1', 999, 'app_settings')]);

    expect(setItem).toHaveBeenNthCalledWith(1, KEY, stored(pref({ choice: 'cloud' })));
    expect(setItem).toHaveBeenLastCalledWith(KEY, stored(pref({ choice: 'cloud', cloudConsents: { u1: current(999) } })));
  });
});

describe('saveCloudConsent', () => {
  it('stamps consent for that account while preserving the choice and other accounts, and persists', async () => {
    await saveTranscriptionChoice('cloud');
    await saveCloudConsent('u1', 5, 'app_settings');
    await saveCloudConsent('u2', 999, 'app_settings');
    const expected = pref({ choice: 'cloud', cloudConsents: { u1: current(5), u2: current(999) } });
    expect(cachedTranscriptionPreference()).toEqual(expected);
    expect(setItem).toHaveBeenLastCalledWith(KEY, stored(expected));
  });

  it('keeps a grant given with no session unbound', async () => {
    await saveCloudConsent(null, 5, 'app_settings');
    expect(cachedTranscriptionPreference()).toEqual(pref({ unboundCloudConsent: current(5) }));
  });
});

describe('bindUnboundCloudConsent', () => {
  // Migration: a device-wide grant written by the build before per-account consent belongs to
  // whichever account is signed in at the first launch after the update.
  it('gives a stored device-wide grant to the account, before the startup hydration lands', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 42, cloudConsentVersion: CLOUD_CONSENT_VERSION }));
    await expect(bindUnboundCloudConsent('u1')).resolves.toBe(true);
    // A legacy device-wide stamp names no surface; the ledger records it as a backfill.
    const expected = pref({ choice: 'cloud', cloudConsents: { u1: { at: 42, version: CLOUD_CONSENT_VERSION } } });
    expect(cachedTranscriptionPreference()).toEqual(expected);
    expect(setItem).toHaveBeenCalledWith(KEY, stored(expected));
  });

  it('binds only once: the next account to sign in gets nothing', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ cloudConsentGrantedAt: 42, cloudConsentVersion: CLOUD_CONSENT_VERSION }));
    await bindUnboundCloudConsent('u1');
    getItem.mockImplementation(async () => setItem.mock.calls.at(-1)?.[1] ?? null);
    await bindUnboundCloudConsent('u2');
    expect(cachedTranscriptionPreference().cloudConsents).toEqual({ u1: { at: 42, version: CLOUD_CONSENT_VERSION } });
  });

  it('writes nothing when there is nothing to bind', async () => {
    await expect(bindUnboundCloudConsent('u1')).resolves.toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('writes nothing for an outdated device-wide grant', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ cloudConsentGrantedAt: 42 }));
    await bindUnboundCloudConsent('u1');
    expect(setItem).not.toHaveBeenCalled();
    expect(cachedTranscriptionPreference().cloudConsents).toEqual({});
  });

  it('tells grant listeners, so a take waiting on the migrated grant drains', async () => {
    const listener = jest.fn();
    const stop = onTranscriptionPreferenceLanded(listener);
    getItem.mockResolvedValueOnce(JSON.stringify({ cloudConsentGrantedAt: 42, cloudConsentVersion: CLOUD_CONSENT_VERSION }));
    await bindUnboundCloudConsent('u1');
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('hasCloudConsentForTake', () => {
  it('reads storage, so a take drained before the startup hydration sees its owner\'s grant', async () => {
    getItem.mockResolvedValueOnce(stored(pref({ cloudConsents: { u1: current(42) } })));
    await expect(hasCloudConsentForTake({ uid: 'u1' })).resolves.toBe(true);
  });

  it('is false for a take owned by an account that has not consented, whoever else has', async () => {
    getItem.mockResolvedValueOnce(stored(pref({ cloudConsents: { u1: current(42) } })));
    await expect(hasCloudConsentForTake({ uid: 'u2' })).resolves.toBe(false);
  });

  it('is false for a grant given against an older disclosure', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ cloudConsents: { u1: { at: 42, version: 'old' } } }));
    await expect(hasCloudConsentForTake({ uid: 'u1' })).resolves.toBe(false);
  });

  it('is false for a device-wide grant nobody has claimed yet', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ cloudConsentGrantedAt: 42, cloudConsentVersion: CLOUD_CONSENT_VERSION }));
    await expect(hasCloudConsentForTake({ uid: 'u1' })).resolves.toBe(false);
  });

  it('accepts the grant of the account a re-owned take was merged from', async () => {
    getItem.mockResolvedValueOnce(stored(pref({ cloudConsents: { anon: current(42) } })));
    await expect(hasCloudConsentForTake({ uid: 'perm', mergedFrom: 'anon' })).resolves.toBe(true);
  });
});

describe('preference landed listener', () => {
  it('tells listeners when a choice or consent write lands', async () => {
    const listener = jest.fn();
    const stop = onTranscriptionPreferenceLanded(listener);
    await saveTranscriptionChoice('onDevice');
    await saveCloudConsent('u1', 5, 'app_settings');
    await saveCloudChoiceWithConsent('u1', 6, 'app_settings');
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    await saveCloudConsent('u1', 7, 'app_settings');
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('says nothing for a failed write', async () => {
    const listener = jest.fn();
    const stop = onTranscriptionPreferenceLanded(listener);
    setItem.mockRejectedValueOnce(new Error('write boom'));
    await expect(saveCloudConsent('u1', 5, 'app_settings')).resolves.toBe(false);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it('reports a listener that throws and still tells the others', async () => {
    const boom = new Error('listener boom');
    const other = jest.fn();
    const stopA = onTranscriptionPreferenceLanded(() => {
      throw boom;
    });
    const stopB = onTranscriptionPreferenceLanded(other);
    await expect(saveCloudConsent('u1', 5, 'app_settings')).resolves.toBe(true);
    expect(other).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(boom, { tags: { flow: 'transcriptionPreferenceLanded' } });
    stopA();
    stopB();
  });
});

describe('forgetCloudConsent (GOO-893)', () => {
  it('forgets only that account\'s grant, after hydrating, and announces it', async () => {
    getItem.mockResolvedValueOnce(stored(pref({ choice: 'cloud', cloudConsents: { u1: current(5), u2: current(6) } })));
    const landed = jest.fn();
    const unsubscribe = onTranscriptionPreferenceLanded(landed);
    await expect(forgetCloudConsent('u1')).resolves.toBe(true);
    unsubscribe();
    expect(cachedTranscriptionPreference()).toEqual(pref({ choice: 'cloud', cloudConsents: { u2: current(6) } }));
    expect(landed).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the account holds no grant', async () => {
    await expect(forgetCloudConsent('nobody')).resolves.toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  });
});
