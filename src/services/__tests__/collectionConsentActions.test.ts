import * as Sentry from '@sentry/react-native';
import { grantCollectionConsent } from '../collectionConsentActions';
import { saveCloudConsent } from '../transcriptionPreference';
import { activeProcessingWithdrawals, reinstateAccountProcessing } from '../../supabase/journal';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../transcriptionPreference', () => ({ saveCloudConsent: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  activeProcessingWithdrawals: jest.fn(),
  reinstateAccountProcessing: jest.fn(),
}));

const UID = '44444444-4444-4444-8444-444444444444';
const NOW = 1_780_000_000_000;
const mockSave = saveCloudConsent as jest.Mock;
const mockActive = activeProcessingWithdrawals as jest.Mock;
const mockReinstate = reinstateAccountProcessing as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;
const COLLECTION_WITHDRAWAL = { scope: 'collection', requestedAt: 'x', requestedBy: 'user', effectiveAt: 'x', reinstatedAt: null };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
  mockSave.mockResolvedValue(true);
  mockActive.mockResolvedValue([]);
  mockReinstate.mockResolvedValue(undefined);
});

afterEach(() => {
  delete process.env.EXPO_PUBLIC_USE_SUPABASE;
  jest.restoreAllMocks();
});

describe('grantCollectionConsent', () => {
  it('records the device grant for the account on the given channel, without choosing an engine', async () => {
    await expect(grantCollectionConsent(UID, 'app_settings', { withdrawn: false })).resolves.toBe(true);
    expect(mockSave).toHaveBeenCalledWith(UID, NOW, 'app_settings');
    expect(mockActive).not.toHaveBeenCalled();
    expect(mockReinstate).not.toHaveBeenCalled();
  });

  it('reinstates a withdrawal the caller knows is in force before granting', async () => {
    await expect(grantCollectionConsent(UID, 'app_settings', { withdrawn: true })).resolves.toBe(true);
    expect(mockReinstate).toHaveBeenCalledWith('collection', UID);
    expect(mockReinstate.mock.invocationCallOrder[0]).toBeLessThan(mockSave.mock.invocationCallOrder[0]);
  });

  it('reads the withdrawals itself when the caller does not know them', async () => {
    mockActive.mockResolvedValueOnce([COLLECTION_WITHDRAWAL]);
    await expect(grantCollectionConsent(UID, 'app_record_prompt')).resolves.toBe(true);
    expect(mockActive).toHaveBeenCalledWith(UID);
    expect(mockReinstate).toHaveBeenCalledWith('collection', UID);
    expect(mockSave).toHaveBeenCalledWith(UID, NOW, 'app_record_prompt');
  });

  it('does not reinstate when only optional sharing is withdrawn', async () => {
    mockActive.mockResolvedValueOnce([{ ...COLLECTION_WITHDRAWAL, scope: 'optional_sharing' }]);
    await expect(grantCollectionConsent(UID, 'app_settings')).resolves.toBe(true);
    expect(mockReinstate).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalled();
  });

  it('grants nothing and reports when the withdrawals cannot be read', async () => {
    const error = new Error('offline');
    mockActive.mockRejectedValueOnce(error);
    await expect(grantCollectionConsent(UID, 'app_settings')).resolves.toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledWith(error, { tags: { flow: 'grantCollectionConsent' } });
  });

  it('grants nothing and reports when the reinstatement fails', async () => {
    const error = new Error('expected_caller_mismatch');
    mockReinstate.mockRejectedValueOnce(error);
    await expect(grantCollectionConsent(UID, 'app_settings', { withdrawn: true })).resolves.toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledWith(error, { tags: { flow: 'grantCollectionConsent' } });
  });

  it('resolves false when the device grant cannot be stored', async () => {
    mockSave.mockResolvedValueOnce(false);
    await expect(grantCollectionConsent(UID, 'app_settings', { withdrawn: false })).resolves.toBe(false);
  });

  it('holds a grant with no account unbound, with no withdrawal to read', async () => {
    await expect(grantCollectionConsent(null, 'app_settings')).resolves.toBe(true);
    expect(mockActive).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith(null, NOW, 'app_settings');
  });

  it('in Firebase mode, the device grant alone: no withdrawal authority to read or reinstate', async () => {
    delete process.env.EXPO_PUBLIC_USE_SUPABASE;
    await expect(grantCollectionConsent(UID, 'app_settings', { withdrawn: true })).resolves.toBe(true);
    expect(mockActive).not.toHaveBeenCalled();
    expect(mockReinstate).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith(UID, NOW, 'app_settings');
  });
});
