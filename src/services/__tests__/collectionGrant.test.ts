import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { activeProcessingWithdrawals } from '../../supabase/journal';
import {
  CLOUD_CONSENT_VERSION,
  serializeTranscriptionPreference,
  type CloudConsentGrant,
} from '../transcriptionPreferenceState';
import { awaitCollectionGrantRecord } from '../consentLedger';
import { isFeatureOn } from '../killSwitches';
import {
  asServerGrantRefusal,
  CollectionGrantRequiredError,
  collectionGrantStatus,
  dropServerRejectedGrant,
  isCollectionGrantRequired,
  isCollectionGrantRequiredError,
  onCollectionGrantRefused,
  requireCollectionGrant,
  ServerGrantRefusalError,
  serverGrantRefusalOr,
} from '../collectionGrant';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ activeProcessingWithdrawals: jest.fn() }));
jest.mock('../killSwitches', () => ({ isFeatureOn: jest.fn() }));
jest.mock('../consentLedger', () => ({ awaitCollectionGrantRecord: jest.fn() }));

const getItem = AsyncStorage.getItem as jest.Mock;
const withdrawalRows = activeProcessingWithdrawals as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;
const featureOn = isFeatureOn as jest.Mock;
const flush = awaitCollectionGrantRecord as jest.Mock;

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
  withdrawalRows.mockResolvedValue([]);
  storeGrants({ u1: current });
  // The collection_grant_gate switch is off, as seeded, unless a test turns it on.
  featureOn.mockImplementation(() => false);
  flush.mockResolvedValue(undefined);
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

describe('waiting for the server to record the grant (GOO-1020)', () => {
  const recorded = { ...current, recorded: true as const };

  function gateOn(): void {
    featureOn.mockImplementation((key: string) => key === 'collection_grant_gate');
  }

  it('does not wait with the switch off, as seeded: an unrecorded grant is granted and nothing is sent', async () => {
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');
    expect(flush).not.toHaveBeenCalled();
  });

  it('with the switch on, is granted at once for a grant the server has recorded', async () => {
    gateOn();
    storeGrants({ u1: recorded });
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');
    expect(flush).not.toHaveBeenCalled();
  });

  it('with the switch on, sends an unrecorded grant and is granted once the send has recorded it', async () => {
    gateOn();
    flush.mockImplementation(async () => {
      storeGrants({ u1: recorded });
    });
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');
    expect(flush).toHaveBeenCalledWith('u1');
  });

  it('with the switch on, is unknown (kept and retried) when the send leaves the grant unrecorded, and reports nothing', async () => {
    gateOn();
    await expect(collectionGrantStatus('u1')).resolves.toBe('unknown');
    expect(flush).toHaveBeenCalledWith('u1');
    expect(captureException).not.toHaveBeenCalled();
    await expect(requireCollectionGrant('u1')).rejects.toMatchObject({ status: 'unknown' });
  });

  it('with the switch on, a merged take with only the merged-from grant is missing: the destination is asked', async () => {
    gateOn();
    storeGrants({ anon: recorded });
    await expect(collectionGrantStatus('u1', { mergedFrom: 'anon' })).resolves.toBe('missing');
    await expect(requireCollectionGrant('u1', { mergedFrom: 'anon' })).rejects.toMatchObject({ status: 'missing' });
    expect(flush).not.toHaveBeenCalled();
  });

  it('with the switch on, a merged take goes on the destination’s own grant, once recorded', async () => {
    gateOn();
    storeGrants({ anon: recorded, u1: recorded });
    await expect(collectionGrantStatus('u1', { mergedFrom: 'anon' })).resolves.toBe('granted');
    storeGrants({ anon: recorded, u1: current });
    await expect(collectionGrantStatus('u1', { mergedFrom: 'anon' })).resolves.toBe('unknown');
    expect(flush).toHaveBeenCalledWith('u1');
  });

  it('with the switch off, the merged-from grant still covers a merged take', async () => {
    storeGrants({ anon: current });
    await expect(collectionGrantStatus('u1', { mergedFrom: 'anon' })).resolves.toBe('granted');
  });

  it('never waits for a grant that is missing or withdrawn: those are missing, as before', async () => {
    gateOn();
    storeGrants({});
    await expect(collectionGrantStatus('u1')).resolves.toBe('missing');
    storeGrants({ u1: current });
    withdrawalRows.mockResolvedValue([ACTIVE_COLLECTION_WITHDRAWAL]);
    await expect(collectionGrantStatus('u1')).resolves.toBe('missing');
    expect(flush).not.toHaveBeenCalled();
  });
});

describe('dropServerRejectedGrant (GOO-1020 B2)', () => {
  const recorded = { ...current, recorded: true as const };
  const setItem = AsyncStorage.setItem as jest.Mock;

  beforeEach(() => {
    featureOn.mockImplementation((key: string) => key === 'collection_grant_gate');
    // Writes land in the storage the next read sees.
    setItem.mockImplementation(async (_key: string, value: string) => {
      getItem.mockResolvedValue(value);
    });
  });

  it('drops a recorded own grant the server keeps refusing, so the account is asked, and a fresh grant is admitted', async () => {
    storeGrants({ u1: recorded, u2: recorded });
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');

    await dropServerRejectedGrant('u1');

    await expect(collectionGrantStatus('u1')).resolves.toBe('missing'); // the card offers the switch
    await expect(collectionGrantStatus('u2')).resolves.toBe('granted'); // another account's grant stays
    expect(captureException).not.toHaveBeenCalled();

    // A fresh grant: a new stamp, so a new ledger row, recorded by the outbox send.
    storeGrants({ u1: { at: 2, version: CLOUD_CONSENT_VERSION }, u2: recorded });
    flush.mockImplementation(async () => {
      storeGrants({ u1: { at: 2, version: CLOUD_CONSENT_VERSION, recorded: true }, u2: recorded });
    });
    await expect(collectionGrantStatus('u1')).resolves.toBe('granted');
  });

  it('leaves an unrecorded grant to the outbox, and does nothing without an account or a grant', async () => {
    storeGrants({ u1: current });
    await dropServerRejectedGrant('u1');
    await dropServerRejectedGrant(null);
    storeGrants({});
    await dropServerRejectedGrant('u1');
    expect(setItem).not.toHaveBeenCalled();
  });

  it('never rejects: an unreadable preference reads as no grant', async () => {
    getItem.mockRejectedValue(new Error('storage'));
    await expect(dropServerRejectedGrant('u1')).resolves.toBeUndefined();
  });
});

describe('serverGrantRefusalOr (GOO-1020)', () => {
  it('turns the server’s refusal into the unknown refusal and tells the inline notes', () => {
    const heard: string[] = [];
    const stop = onCollectionGrantRefused((status) => heard.push(status));
    const mapped = serverGrantRefusalOr(new Error('collection_grant_missing [code=P0001]'));
    stop();
    expect(mapped).toBeInstanceOf(ServerGrantRefusalError);
    expect(isCollectionGrantRequired(mapped) && mapped.status).toBe('unknown');
    expect(heard).toEqual(['unknown']);
  });

  it('passes every other error through untouched, telling no one', () => {
    const heard: string[] = [];
    const stop = onCollectionGrantRefused((status) => heard.push(status));
    const other = new Error('daily_quota_exceeded [code=P0001]');
    expect(serverGrantRefusalOr(other)).toBe(other);
    expect(serverGrantRefusalOr('collection_grant_missing')).toBe('collection_grant_missing');
    stop();
    expect(heard).toEqual([]);
  });
});

describe('asServerGrantRefusal (GOO-1020)', () => {
  it('reads the server’s collection_grant_missing as unknown', () => {
    const refusal = asServerGrantRefusal(new Error('collection_grant_missing [code=P0001]'));
    expect(refusal).toBeInstanceOf(CollectionGrantRequiredError);
    expect(refusal).toBeInstanceOf(ServerGrantRefusalError);
    expect(refusal?.name).toBe('ServerGrantRefusalError');
    expect(refusal?.status).toBe('unknown');
    expect(asServerGrantRefusal(new Error('collection_grant_missing'))?.status).toBe('unknown');
  });

  it('leaves every other error alone, including one that only mentions the code', () => {
    expect(asServerGrantRefusal(new Error('processing_withdrawn [code=P0001]'))).toBeNull();
    expect(asServerGrantRefusal(new Error('not collection_grant_missing [code=P0001]'))).toBeNull();
    expect(asServerGrantRefusal('collection_grant_missing')).toBeNull();
    expect(asServerGrantRefusal(null)).toBeNull();
    expect(asServerGrantRefusal(new CollectionGrantRequiredError('missing'))).toBeNull();
  });
});
