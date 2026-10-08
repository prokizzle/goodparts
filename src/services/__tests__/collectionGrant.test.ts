import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { activeProcessingWithdrawals } from '../../supabase/journal';
import {
  CLOUD_CONSENT_VERSION,
  serializeTranscriptionPreference,
  type CloudConsentGrant,
} from '../transcriptionPreferenceState';
import {
  CollectionGrantRequiredError,
  collectionGrantStatus,
  isCollectionGrantRequired,
  isCollectionGrantRequiredError,
  onCollectionGrantRefused,
  requireCollectionGrant,
} from '../collectionGrant';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ activeProcessingWithdrawals: jest.fn() }));

const getItem = AsyncStorage.getItem as jest.Mock;
const withdrawalRows = activeProcessingWithdrawals as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;

const ACTIVE_COLLECTION_WITHDRAWAL = {
  scope: 'collection', requestedAt: '2026-09-22T00:00:00.000Z', requestedBy: 'u1',
  effectiveAt: '2026-09-22T00:00:00.000Z', reinstatedAt: null,
};

function storeGrants(cloudConsents: Record<string, CloudConsentGrant>): void {
  getItem.mockResolvedValue(serializeTranscriptionPreference({ choice: 'cloud', cloudConsents, unboundCloudConsent: null }));
}

const current = { at: 1, version: CLOUD_CONSENT_VERSION };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
  withdrawalRows.mockResolvedValue([]);
  storeGrants({ u1: current });
});

afterAll(() => {
  delete process.env.EXPO_PUBLIC_USE_SUPABASE;
});

describe('collectionGrantStatus', () => {
  it('is granted for a current-version device grant with no active collection withdrawal', async () => {
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');
    expect(withdrawalRows).toHaveBeenCalledWith('u1');
  });

  it('is missing with no device grant, without asking the server', async () => {
    storeGrants({});
    await expect(collectionGrantStatus('u1')).resolves.toBe('missing');
    expect(withdrawalRows).not.toHaveBeenCalled();
  });

  it('is missing with no account', async () => {
    await expect(collectionGrantStatus(null)).resolves.toBe('missing');
  });

  it('is missing for a grant of an older disclosure version', async () => {
    storeGrants({ u1: { at: 1, version: '2026-10-08' } });
    await expect(collectionGrantStatus('u1')).resolves.toBe('missing');
  });

  it('is missing while a collection withdrawal is in force, even with a device grant', async () => {
    withdrawalRows.mockResolvedValue([ACTIVE_COLLECTION_WITHDRAWAL]);
    await expect(collectionGrantStatus('u1')).resolves.toBe('missing');
  });

  it('accepts the merged-from account’s grant and still checks the owner’s withdrawals', async () => {
    storeGrants({ anon: current });
    await expect(collectionGrantStatus('u1', { mergedFrom: 'anon' })).resolves.toBe('granted');
    expect(withdrawalRows).toHaveBeenCalledWith('u1');
    await expect(collectionGrantStatus('u1')).resolves.toBe('missing');
  });

  it('is unknown, and reported, when the withdrawal authority cannot be read (fails closed)', async () => {
    const error = new Error('offline');
    withdrawalRows.mockRejectedValue(error);
    await expect(collectionGrantStatus('u1')).resolves.toBe('unknown');
    expect(captureException).toHaveBeenCalledWith(error, { tags: { flow: 'cloudConsentWithdrawalCheck' } });
  });

  it('uses the device grant alone in Firebase mode', async () => {
    delete process.env.EXPO_PUBLIC_USE_SUPABASE;
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');
    expect(withdrawalRows).not.toHaveBeenCalled();
  });
});

describe('requireCollectionGrant', () => {
  it('resolves when granted', async () => {
    await expect(requireCollectionGrant('u1')).resolves.toBeUndefined();
  });

  it('throws a typed missing refusal and tells listeners', async () => {
    storeGrants({});
    const heard = jest.fn();
    const stop = onCollectionGrantRefused(heard);
    const refusal = requireCollectionGrant('u1');
    await expect(refusal).rejects.toBeInstanceOf(CollectionGrantRequiredError);
    await expect(refusal).rejects.toMatchObject({ status: 'missing' });
    expect(heard).toHaveBeenCalledWith('missing');
    stop();
    await expect(requireCollectionGrant('u1')).rejects.toThrow(CollectionGrantRequiredError);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('throws a typed unknown refusal when the authority is unreadable', async () => {
    withdrawalRows.mockRejectedValue(new Error('offline'));
    await expect(requireCollectionGrant('u1')).rejects.toMatchObject({ status: 'unknown' });
  });

  it('accepts a merged-from grant', async () => {
    storeGrants({ anon: current });
    await expect(requireCollectionGrant('u1', { mergedFrom: 'anon' })).resolves.toBeUndefined();
  });

  it('keeps calling the other listeners when one throws', async () => {
    storeGrants({});
    const stopBad = onCollectionGrantRefused(() => {
      throw new Error('listener broke');
    });
    const good = jest.fn();
    const stopGood = onCollectionGrantRefused(good);
    await expect(requireCollectionGrant('u1')).rejects.toThrow(CollectionGrantRequiredError);
    expect(good).toHaveBeenCalledWith('missing');
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'collectionGrantRefused' } });
    stopBad();
    stopGood();
  });
});

describe('CollectionGrantRequiredError', () => {
  it('says why nothing was sent, by reason', () => {
    expect(new CollectionGrantRequiredError('missing').message).toMatch(/nothing was sent/i);
    expect(new CollectionGrantRequiredError('unknown').message).toMatch(/couldn.t check/i);
  });

  it('is recognised by isCollectionGrantRequired', () => {
    expect(isCollectionGrantRequired(new CollectionGrantRequiredError('missing'))).toBe(true);
    expect(isCollectionGrantRequired(new Error('other'))).toBe(false);
    expect(isCollectionGrantRequired(null)).toBe(false);
  });
});

describe('pinned public API (contract v2: other sessions build against these names)', () => {
  it('exposes the refusal status as `status` and the guard as isCollectionGrantRequiredError', async () => {
    const missing = new CollectionGrantRequiredError('missing');
    expect(missing.status).toBe('missing');
    expect(missing.reason).toBe('missing');
    expect(new CollectionGrantRequiredError('unknown').status).toBe('unknown');
    expect(missing.name).toBe('CollectionGrantRequiredError');
    expect(isCollectionGrantRequiredError(missing)).toBe(true);
    expect(isCollectionGrantRequiredError(new Error('other'))).toBe(false);
  });

  it('takes a null mergedFrom as no merged-from account', async () => {
    storeGrants({ u1: current });
    await expect(collectionGrantStatus('u1', { mergedFrom: null })).resolves.toBe('granted');
    storeGrants({});
    await expect(requireCollectionGrant('u1', { mergedFrom: null })).rejects.toMatchObject({ status: 'missing' });
  });
});
