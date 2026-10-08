import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  loadAnalyticsIntents,
  resetAnalyticsIntentStoreForTests,
  updateAnalyticsIntents,
} from '../analyticsIntentStore';
import { EMPTY_ANALYTICS_INTENTS, withAnalyticsIntent, withClaimAsked } from '../analyticsIntentState';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
let disk: Record<string, string> = {};

beforeEach(() => {
  jest.clearAllMocks();
  resetAnalyticsIntentStoreForTests();
  disk = {};
  getItem.mockImplementation(async (key: string) => disk[key] ?? null);
  setItem.mockImplementation(async (key: string, value: string) => {
    disk[key] = value;
  });
});

describe('analyticsIntentStore', () => {
  it('reads an empty store, or one storage cannot read, as no intents', async () => {
    await expect(loadAnalyticsIntents()).resolves.toEqual(EMPTY_ANALYTICS_INTENTS);
    getItem.mockRejectedValueOnce(new Error('disk'));
    await expect(loadAnalyticsIntents()).resolves.toEqual(EMPTY_ANALYTICS_INTENTS);
  });

  it('writes a change and reads it back, under its own key', async () => {
    const grant = { kind: 'grant', at: 1, version: 'v', channel: 'app_settings' } as const;
    const stored = await updateAnalyticsIntents((s) => withAnalyticsIntent(s, 'u1', grant));
    expect(stored.intents.u1).toEqual(grant);
    expect(Object.keys(disk)).toEqual(['goodparts:analyticsConsentIntent']);
    await expect(loadAnalyticsIntents()).resolves.toEqual(stored);
  });

  it('rejects a change, and writes nothing, when storage cannot be read', async () => {
    await updateAnalyticsIntents((s) => withClaimAsked(s, 'u1'));
    getItem.mockRejectedValueOnce(new Error('disk'));
    const change = jest.fn((s) => withClaimAsked(s, 'u2'));
    await expect(updateAnalyticsIntents(change)).rejects.toThrow('disk');
    expect(change).not.toHaveBeenCalled();
    expect(setItem).toHaveBeenCalledTimes(1);
    await expect(loadAnalyticsIntents()).resolves.toMatchObject({ claimAsked: ['u1'] });
  });

  it('does not write a change that changed nothing', async () => {
    await updateAnalyticsIntents((s) => s);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('applies changes one at a time, so none is lost, and survives a failed write', async () => {
    setItem.mockRejectedValueOnce(new Error('full'));
    const first = updateAnalyticsIntents((s) => withClaimAsked(s, 'u1'));
    const second = updateAnalyticsIntents((s) => withClaimAsked(s, 'u2'));
    await expect(first).rejects.toThrow('full');
    await expect(second).resolves.toEqual({ intents: {}, claimAsked: ['u2'], revokedAt: {} });
    const third = await updateAnalyticsIntents((s) => withClaimAsked(s, 'u3'));
    expect(third.claimAsked).toEqual(['u2', 'u3']);
  });
});
