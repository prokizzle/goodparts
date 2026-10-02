import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearStoredSecurityNotice,
  parseStoredSecurityNotice,
  readStoredSecurityNotice,
  saveStoredSecurityNotice,
  SECURITY_NOTICE_CACHE_KEY,
} from '../securityNoticeCache';
import { addAppBreadcrumb } from '../sentry';
import type { SecurityNotice } from '../../supabase/securityNoticeRpc';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));

const NOTICE: SecurityNotice = { id: 7, title: 'Important', body: 'Body.', severity: 'urgent', url: null, ackedAt: null };
const stored = { uid: 'u1', notice: NOTICE, pendingAck: true };

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
});

describe('parseStoredSecurityNotice', () => {
  it('reads what this account stored', () => {
    expect(parseStoredSecurityNotice(JSON.stringify(stored), 'u1')).toEqual({ notice: NOTICE, pendingAck: true });
    const linked = { ...stored, notice: { ...NOTICE, url: 'https://goodparts.ai/n' } };
    expect(parseStoredSecurityNotice(JSON.stringify(linked), 'u1')?.notice.url).toBe('https://goodparts.ai/n');
  });

  it.each([
    ['nothing stored', null],
    ['not JSON', '{'],
    ['not an object', '[1]'],
    ['another account', JSON.stringify({ ...stored, uid: 'u2' })],
    ['no pending flag', JSON.stringify({ ...stored, pendingAck: 'yes' })],
    ['no notice', JSON.stringify({ ...stored, notice: null })],
    ['a fractional id', JSON.stringify({ ...stored, notice: { ...NOTICE, id: 1.5 } })],
    ['an empty title', JSON.stringify({ ...stored, notice: { ...NOTICE, title: ' ' } })],
    ['no body', JSON.stringify({ ...stored, notice: { ...NOTICE, body: 3 } })],
    ['no severity', JSON.stringify({ ...stored, notice: { ...NOTICE, severity: null } })],
    ['a url that is not text', JSON.stringify({ ...stored, notice: { ...NOTICE, url: 4 } })],
  ])('is null for %s', (_label, raw) => {
    expect(parseStoredSecurityNotice(raw, 'u1')).toBeNull();
  });

  it('never restores an acknowledgement time: what is stored is, by definition, not acknowledged', () => {
    const acked = { ...stored, notice: { ...NOTICE, ackedAt: '2026-10-02T13:00:00Z' } };
    expect(parseStoredSecurityNotice(JSON.stringify(acked), 'u1')?.notice.ackedAt).toBeNull();
  });
});

describe('the stored copy', () => {
  it('round-trips for the account that saved it', async () => {
    await saveStoredSecurityNotice('u1', { notice: NOTICE, pendingAck: true });
    await expect(readStoredSecurityNotice('u1')).resolves.toEqual({ notice: NOTICE, pendingAck: true });
  });

  it('is nothing, and is removed, for any other account', async () => {
    await saveStoredSecurityNotice('u1', { notice: NOTICE, pendingAck: false });
    await expect(readStoredSecurityNotice('u2')).resolves.toBeNull();
    await expect(AsyncStorage.getItem(SECURITY_NOTICE_CACHE_KEY)).resolves.toBeNull();
  });

  it('is nothing when nothing is stored, and removes nothing', async () => {
    await expect(readStoredSecurityNotice('u1')).resolves.toBeNull();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
  });

  it('clears', async () => {
    await saveStoredSecurityNotice('u1', { notice: NOTICE, pendingAck: false });
    await clearStoredSecurityNotice();
    await expect(readStoredSecurityNotice('u1')).resolves.toBeNull();
  });

  it('leaves a breadcrumb, and never throws, when storage fails', async () => {
    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('disk'));
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce('disk');
    (AsyncStorage.removeItem as jest.Mock).mockRejectedValueOnce(new Error('disk'));

    await expect(readStoredSecurityNotice('u1')).resolves.toBeNull();
    await expect(saveStoredSecurityNotice('u1', { notice: NOTICE, pendingAck: false })).resolves.toBeUndefined();
    await expect(clearStoredSecurityNotice()).resolves.toBeUndefined();
    expect(addAppBreadcrumb).toHaveBeenCalledTimes(3);
    expect(addAppBreadcrumb).toHaveBeenCalledWith('security-notice', 'stored notice: read failed', { error: 'disk' }, 'warning');
    expect(addAppBreadcrumb).toHaveBeenCalledWith('security-notice', 'stored notice: save failed', { error: 'disk' }, 'warning');
  });
});
