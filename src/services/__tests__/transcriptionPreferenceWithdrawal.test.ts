import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { currentProcessingWithdrawals } from '../../supabase/journal';
import {
  CLOUD_CONSENT_VERSION,
  serializeTranscriptionPreference,
} from '../transcriptionPreferenceState';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ currentProcessingWithdrawals: jest.fn() }));

const getItem = AsyncStorage.getItem as jest.Mock;
const withdrawalRows = currentProcessingWithdrawals as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;

describe('hasCloudConsentForTake with server withdrawal authority', () => {
  let hasCloudConsentForTake: typeof import('../transcriptionPreference').hasCloudConsentForTake;

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    ({ hasCloudConsentForTake } = require('../transcriptionPreference'));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    getItem.mockResolvedValue(serializeTranscriptionPreference({
      choice: 'cloud',
      cloudConsents: { u1: { at: 1, version: CLOUD_CONSENT_VERSION } },
      unboundCloudConsent: null,
    }));
    withdrawalRows.mockResolvedValue([]);
  });

  afterAll(() => {
    delete process.env.EXPO_PUBLIC_USE_SUPABASE;
  });

  it('refuses cloud processing when collection withdrawal is active', async () => {
    withdrawalRows.mockResolvedValue([{
      scope: 'collection', requestedAt: '2026-09-22T00:00:00.000Z', requestedBy: 'u1',
      effectiveAt: '2026-09-22T00:00:00.000Z', reinstatedAt: null,
    }]);

    await expect(hasCloudConsentForTake({ uid: 'u1' })).resolves.toBe(false);
  });

  it('allows cloud processing when collection withdrawal is not active', async () => {
    withdrawalRows.mockResolvedValue([{
      scope: 'optional_sharing', requestedAt: '2026-09-22T00:00:00.000Z', requestedBy: 'u1',
      effectiveAt: '2026-09-22T00:00:00.000Z', reinstatedAt: null,
    }]);

    await expect(hasCloudConsentForTake({ uid: 'u1' })).resolves.toBe(true);
  });

  it('checks the server for anonymous takes too', async () => {
    await expect(hasCloudConsentForTake({ uid: null, mergedFrom: 'u1' })).resolves.toBe(true);
    expect(withdrawalRows).toHaveBeenCalledWith(null);
  });

  it('fails closed and reports server withdrawal errors', async () => {
    const error = new Error('offline');
    withdrawalRows.mockRejectedValue(error);

    await expect(hasCloudConsentForTake({ uid: 'u1' })).resolves.toBe(false);
    expect(captureException).toHaveBeenCalledWith(error, {
      tags: { flow: 'cloudConsentWithdrawalCheck' },
    });
  });
});
