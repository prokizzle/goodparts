import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  cachedTranscriptionPreference,
  loadTranscriptionPreference,
  saveTranscriptionChoice,
  saveCloudConsent,
} from '../transcriptionPreference';
import { DEFAULT_TRANSCRIPTION_PREFERENCE } from '../transcriptionPreferenceState';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;

const KEY = 'goodparts:transcriptionPreference';

// The module keeps a synchronous in-memory cache. Reset it to the default before
// each test by loading from an empty store, then clear the mocks so assertions
// only see the calls the test itself makes.
beforeEach(async () => {
  jest.clearAllMocks();
  getItem.mockResolvedValue(null);
  setItem.mockResolvedValue(undefined);
  await loadTranscriptionPreference();
  jest.clearAllMocks();
  setItem.mockResolvedValue(undefined);
});

describe('cachedTranscriptionPreference', () => {
  it('returns the default before anything is saved', () => {
    expect(cachedTranscriptionPreference()).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
  });
});

describe('loadTranscriptionPreference', () => {
  it('hydrates the cache from a valid stored object', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 42 }));
    const pref = await loadTranscriptionPreference();
    expect(pref).toEqual({ choice: 'cloud', cloudConsentGrantedAt: 42 });
    expect(cachedTranscriptionPreference()).toEqual({ choice: 'cloud', cloudConsentGrantedAt: 42 });
    expect(getItem).toHaveBeenCalledWith(KEY);
  });

  it('falls back to the default when storage is empty', async () => {
    getItem.mockResolvedValueOnce(null);
    expect(await loadTranscriptionPreference()).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
  });

  it('logs to Sentry and falls back to the default when the read throws', async () => {
    const err = new Error('storage boom');
    getItem.mockRejectedValueOnce(err);
    const pref = await loadTranscriptionPreference();
    expect(pref).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(captureException).toHaveBeenCalledWith(err, {
      tags: { flow: 'loadTranscriptionPreference' },
    });
  });

  it('logs to Sentry and falls back to the default on corrupt JSON', async () => {
    getItem.mockResolvedValueOnce('not json');
    const pref = await loadTranscriptionPreference();
    expect(pref).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(captureException).toHaveBeenCalledTimes(1);
  });
});

describe('saveTranscriptionChoice', () => {
  it('updates the cache and persists the serialized preference', async () => {
    await saveTranscriptionChoice('onDevice');
    expect(cachedTranscriptionPreference()).toEqual({
      choice: 'onDevice',
      cloudConsentGrantedAt: null,
    });
    expect(setItem).toHaveBeenCalledWith(
      KEY,
      JSON.stringify({ choice: 'onDevice', cloudConsentGrantedAt: null }),
    );
  });

  it('logs to Sentry and does not reject when the write fails', async () => {
    const err = new Error('write boom');
    setItem.mockRejectedValueOnce(err);
    await expect(saveTranscriptionChoice('cloud')).resolves.toBeUndefined();
    // The in-memory cache still reflects the new value even though the write failed.
    expect(cachedTranscriptionPreference().choice).toBe('cloud');
    expect(captureException).toHaveBeenCalledWith(err, {
      tags: { flow: 'saveTranscriptionPreference' },
    });
  });
});

describe('write serialization', () => {
  it('keeps the chain alive (and stays void-safe) if a write op throws unexpectedly', async () => {
    // Force the op itself to reject: setItem fails AND the Sentry reporter throws in the catch.
    setItem.mockRejectedValueOnce(new Error('write fail'));
    captureException.mockImplementationOnce(() => {
      throw new Error('reporter blew up');
    });
    // The returned promise still resolves (no unhandled rejection under `void save…`)...
    await expect(saveTranscriptionChoice('cloud')).resolves.toBeUndefined();
    // ...and the chain is not wedged, so a later write still runs and lands.
    await saveCloudConsent(7);
    expect(cachedTranscriptionPreference()).toEqual({ choice: 'cloud', cloudConsentGrantedAt: 7 });
    expect(setItem).toHaveBeenLastCalledWith(
      KEY,
      JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 7 }),
    );
  });

  it('persists concurrent choice+consent writes in order, ending with consent set', async () => {
    // The onboarding cloud path fires both writes un-awaited (`void save…`). They target
    // the same key; serialization must land them in submission order so the consent write
    // is last and storage doesn't end on a null-consent snapshot.
    await Promise.all([saveTranscriptionChoice('cloud'), saveCloudConsent(999)]);

    expect(setItem).toHaveBeenNthCalledWith(
      1,
      KEY,
      JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: null }),
    );
    expect(setItem).toHaveBeenLastCalledWith(
      KEY,
      JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 999 }),
    );
    expect(cachedTranscriptionPreference()).toEqual({ choice: 'cloud', cloudConsentGrantedAt: 999 });
  });
});

describe('saveCloudConsent', () => {
  it('stamps consent while preserving the existing choice, and persists', async () => {
    await saveTranscriptionChoice('cloud');
    await saveCloudConsent(999);
    expect(cachedTranscriptionPreference()).toEqual({ choice: 'cloud', cloudConsentGrantedAt: 999 });
    expect(setItem).toHaveBeenLastCalledWith(
      KEY,
      JSON.stringify({ choice: 'cloud', cloudConsentGrantedAt: 999 }),
    );
  });
});
