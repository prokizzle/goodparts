/**
 * Where legal notices go (GOO-914), driven through the recording Supabase fake.
 */
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
const mockGetSession = jest.fn();

jest.mock('../config', () => ({
  get supabase() {
    return Object.assign(mockFake.client, { auth: { getSession: mockGetSession } });
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'u1'),
}));

import {
  clearNoticeContact,
  loadNoticeContact,
  noticeContactClientKey,
  saveNoticeContact,
  signInEmail,
} from '../noticeContact';
import { LEGAL_NOTICES_DISCLOSURE_SHA256 } from '../../services/consentLedgerState';

const ROW = { email: 'sam@test.dev', version: '2026-10-30', set_at: '2026-10-31T00:00:00Z', consent_id: 7 };

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

beforeEach(() => {
  mockFake.reset();
  mockGetSession.mockReset();
});

describe('noticeContactClientKey', () => {
  it('is the version and the moment of agreeing, so a resend is the same key', () => {
    expect(noticeContactClientKey(1000)).toBe('legal_notices:2026-10-30:1000');
  });
});

describe('signInEmail', () => {
  it('is the session\'s address for the account', async () => {
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'sam@test.dev' } } } });
    await expect(signInEmail('u1')).resolves.toBe('sam@test.dev');
  });

  it('is null for another account\'s session, no session, or no address', async () => {
    mockGetSession.mockResolvedValueOnce({ data: { session: { user: { id: 'u2', email: 'x@test.dev' } } } });
    await expect(signInEmail('u1')).resolves.toBeNull();
    mockGetSession.mockResolvedValueOnce({ data: { session: null } });
    await expect(signInEmail('u1')).resolves.toBeNull();
    mockGetSession.mockResolvedValueOnce({ data: { session: { user: { id: 'u1', email: '' } } } });
    await expect(signInEmail('u1')).resolves.toBeNull();
    mockGetSession.mockResolvedValueOnce({ data: { session: { user: { id: 'u1' } } } });
    await expect(signInEmail('u1')).resolves.toBeNull();
  });
});

describe('loadNoticeContact', () => {
  it('reads the account\'s address for GoodParts, pinned to the account', async () => {
    mockFake.on(rpc('my_notice_contact'), { data: ROW });
    await expect(loadNoticeContact('u1')).resolves.toEqual({
      email: 'sam@test.dev',
      version: '2026-10-30',
      setAt: '2026-10-31T00:00:00Z',
    });
    const [call] = mockFake.calls.filter(rpc('my_notice_contact'));
    expect(call.args[0]).toEqual({ p_app: 'goodparts' });
    expect(callerHeader(call)).toBe('u1');
  });

  it('is null when none is set', async () => {
    mockFake.on(rpc('my_notice_contact'), { data: null });
    await expect(loadNoticeContact('u1')).resolves.toBeNull();
  });

  it('rejects on a failed read or an answer it cannot read', async () => {
    mockFake.on(rpc('my_notice_contact'), { error: { message: 'session_mismatch', code: '42501' } });
    await expect(loadNoticeContact('u1')).rejects.toThrow('session_mismatch');
    mockFake.reset();
    mockFake.on(rpc('my_notice_contact'), { data: { email: 'sam@test.dev' } });
    await expect(loadNoticeContact('u1')).rejects.toThrow('cannot read');
    mockFake.reset();
    mockFake.on(rpc('my_notice_contact'), { data: 'sam@test.dev' });
    await expect(loadNoticeContact('u1')).rejects.toThrow('cannot read');
  });
});

describe('saveNoticeContact', () => {
  it('sends the address with the disclosure it was agreed under, pinned to the account', async () => {
    mockFake.on(rpc('set_notice_contact'), { data: ROW });
    await expect(saveNoticeContact('sam@test.dev', 1_793_404_800_000, 'u1')).resolves.toMatchObject({
      email: 'sam@test.dev',
    });
    const [call] = mockFake.calls.filter(rpc('set_notice_contact'));
    expect(call.args[0]).toEqual({
      p_app: 'goodparts',
      p_email: 'sam@test.dev',
      p_version: '2026-10-30',
      p_disclosure_sha256: LEGAL_NOTICES_DISCLOSURE_SHA256,
      p_client_key: 'legal_notices:2026-10-30:1793404800000',
      p_granted_at: new Date(1_793_404_800_000).toISOString(),
    });
    expect(callerHeader(call)).toBe('u1');
  });

  it('rejects on a refusal or an answer it cannot read', async () => {
    mockFake.on(rpc('set_notice_contact'), { error: { message: 'invalid_notice_email', code: '22023' } });
    await expect(saveNoticeContact('x', 1, 'u1')).rejects.toThrow('invalid_notice_email');
    mockFake.reset();
    mockFake.on(rpc('set_notice_contact'), { data: null });
    await expect(saveNoticeContact('sam@test.dev', 1, 'u1')).rejects.toThrow('cannot read');
  });
});

describe('clearNoticeContact', () => {
  it('turns notices by email off for GoodParts, pinned to the account', async () => {
    mockFake.on(rpc('clear_notice_contact'), { data: null });
    await expect(clearNoticeContact('u1')).resolves.toBeUndefined();
    const [call] = mockFake.calls.filter(rpc('clear_notice_contact'));
    expect(call.args[0]).toEqual({ p_app: 'goodparts' });
    expect(callerHeader(call)).toBe('u1');
  });

  it('rejects on a refusal', async () => {
    mockFake.on(rpc('clear_notice_contact'), { error: { message: 'not_authenticated', code: '28000' } });
    await expect(clearNoticeContact('u1')).rejects.toThrow('not_authenticated');
  });
});
